import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import {
  deployments,
  type DeploymentAiAnalysis,
} from "../../db/schema/deployments.js";
import { projects } from "../../db/schema/projects.js";
import { projectEnvVars } from "../../db/schema/project-env-vars.js";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import ApiError from "../../utils/errors.js";
import { sanitizeDeploymentLog } from "../deployments/docker-deployer.service.js";

export const aiAnalysisResultSchema = z.object({
  summary: z.string().min(1),
  rootCause: z.string().min(1),
  category: z.enum([
    "build_error",
    "missing_env",
    "port_mismatch",
    "runtime_crash",
    "k8s_rollout",
    "unknown",
  ]),
  confidence: z.enum(["high", "medium", "low"]),
  steps: z.array(z.string()).min(1),
  suggestedConfigPatch: z
    .object({
      buildCommand: z.string().optional(),
      startCommand: z.string().optional(),
      port: z.number().int().min(1).max(65535).optional(),
      rootDirectory: z.string().optional(),
      missingEnvKeys: z.array(z.string()).optional(),
    })
    .optional(),
});

export type AiAnalysisRawOutput = z.infer<typeof aiAnalysisResultSchema>;

export interface RcaPromptInput {
  deploymentId: string;
  projectMetadata: {
    name: string;
    runtime: string;
    framework: string | null;
    packageManager: string | null;
    rootDirectory: string;
    buildCommand: string | null;
    startCommand: string | null;
    port: number;
    deploymentTarget: string;
  };
  envKeys: string[];
  errorMessage: string | null;
  logTail: string;
  prompt: string;
}

export type AiAnalyzerFn = (
  input: RcaPromptInput,
) => Promise<AiAnalysisRawOutput>;

let mockAiAnalyzer: AiAnalyzerFn | null = null;

export function setMockAiAnalyzer(analyzer: AiAnalyzerFn | null) {
  mockAiAnalyzer = analyzer;
}

export function isAiConfigured(): boolean {
  return Boolean(mockAiAnalyzer || env.AI_API_KEY.trim());
}

function getDefaultModel(provider: "openai" | "gemini" | "anthropic"): string {
  if (env.AI_MODEL.trim()) return env.AI_MODEL.trim();
  if (provider === "openai") return "gpt-4o-mini";
  if (provider === "anthropic") return "claude-3-5-haiku-latest";
  return "gemini-2.5-flash";
}

function tailLines(text: string, maxLines = 150): string {
  if (!text) return "";
  const lines = text.split(/\r?\n/);
  if (lines.length <= maxLines) return text;
  return lines.slice(-maxLines).join("\n");
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

function buildRcaPrompt(input: Omit<RcaPromptInput, "prompt">): string {
  return [
    "You are a senior Site Reliability Engineer diagnosing a failed application deployment.",
    "Analyze the project configuration, configured environment variable key names (values omitted for security), error message, and deployment logs below.",
    "Return ONLY valid JSON matching this exact schema (no markdown, no extra text):",
    "{",
    '  "summary": "1-sentence concise summary of the failure",',
    '  "rootCause": "Detailed technical explanation of why it failed",',
    '  "category": "build_error" | "missing_env" | "port_mismatch" | "runtime_crash" | "k8s_rollout" | "unknown",',
    '  "confidence": "high" | "medium" | "low",',
    '  "steps": ["Actionable fix step 1", "Actionable fix step 2"],',
    '  "suggestedConfigPatch": { "buildCommand"?: string, "startCommand"?: string, "port"?: number, "rootDirectory"?: string, "missingEnvKeys"?: string[] }',
    "}",
    "",
    `Project Metadata: ${JSON.stringify(input.projectMetadata)}`,
    `Configured Environment Variable Keys (names only): ${JSON.stringify(input.envKeys)}`,
    `Error Message: ${input.errorMessage || "None"}`,
    "",
    "Deployment Logs (last 150 lines):",
    input.logTail || "(no logs captured)",
  ].join("\n");
}

async function callProviderApi(prompt: string): Promise<string> {
  const provider = env.AI_PROVIDER;
  const model = getDefaultModel(provider);
  const apiKey = env.AI_API_KEY.trim();

  if (!apiKey) {
    throw ApiError.serviceUnavailable(
      "AI diagnostics is not configured. Set AI_API_KEY in environment variables.",
    );
  }

  if (provider === "gemini") {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" },
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Gemini API error (${res.status}): ${errText}`);
    }
    const data = (await res.json()) as any;
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error("Empty response from Gemini API");
    return text;
  }

  if (provider === "openai") {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: prompt }],
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`OpenAI API error (${res.status}): ${errText}`);
    }
    const data = (await res.json()) as any;
    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw new Error("Empty response from OpenAI API");
    return text;
  }

  // Anthropic
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 1024,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Anthropic API error (${res.status}): ${errText}`);
  }
  const data = (await res.json()) as any;
  const text = data?.content?.[0]?.text;
  if (!text) throw new Error("Empty response from Anthropic API");
  return text;
}

export async function analyzeDeploymentFailure(
  deploymentId: string,
): Promise<typeof deployments.$inferSelect> {
  if (!isAiConfigured()) {
    throw ApiError.serviceUnavailable(
      "AI diagnostics is not configured. Set AI_API_KEY in environment variables.",
    );
  }

  const [deployment] = await db
    .select()
    .from(deployments)
    .where(eq(deployments.id, deploymentId))
    .limit(1);

  if (!deployment) {
    throw ApiError.notFound("Deployment not found");
  }

  const [project] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, deployment.projectId))
    .limit(1);

  if (!project) {
    throw ApiError.notFound("Project not found");
  }

  // Strictly query ONLY key names — never select or decrypt values
  const envKeyRows = await db
    .select({ key: projectEnvVars.key })
    .from(projectEnvVars)
    .where(eq(projectEnvVars.projectId, project.id));

  const envKeys = envKeyRows.map((r) => r.key);
  const sanitizedLogs = sanitizeDeploymentLog(deployment.logs || "", [
    env.AI_API_KEY,
    env.CONTAINER_REGISTRY_TOKEN,
    env.PLATFORM_DOCKER_PRIVATE_KEY,
    env.PLATFORM_KUBECONFIG_BASE64,
  ].filter(Boolean));
  const logTail = tailLines(sanitizedLogs, 150);

  const projectMetadata = {
    name: project.name,
    runtime: project.runtime,
    framework: project.framework,
    packageManager: project.packageManager,
    rootDirectory: project.rootDirectory,
    buildCommand: project.buildCommand,
    startCommand: project.startCommand,
    port: project.port,
    deploymentTarget: project.deploymentTarget,
  };

  const prompt = buildRcaPrompt({
    deploymentId,
    projectMetadata,
    envKeys,
    errorMessage: deployment.errorMessage,
    logTail,
  });

  let parsedOutput: AiAnalysisRawOutput;
  if (mockAiAnalyzer) {
    const raw = await mockAiAnalyzer({
      deploymentId,
      projectMetadata,
      envKeys,
      errorMessage: deployment.errorMessage,
      logTail,
      prompt,
    });
    parsedOutput = aiAnalysisResultSchema.parse(raw);
  } else {
    const rawText = await callProviderApi(prompt);
    const jsonObj = JSON.parse(stripJsonFences(rawText));
    parsedOutput = aiAnalysisResultSchema.parse(jsonObj);
  }

  const aiAnalysis: DeploymentAiAnalysis = {
    ...parsedOutput,
    analyzedAt: new Date().toISOString(),
  };

  const [updated] = await db
    .update(deployments)
    .set({ aiAnalysis })
    .where(eq(deployments.id, deploymentId))
    .returning();

  logger.info("AI deployment failure analysis saved", {
    deploymentId,
    projectId: project.id,
    category: aiAnalysis.category,
    confidence: aiAnalysis.confidence,
  });

  return updated;
}
