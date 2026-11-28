import { z } from "zod";
import "dotenv/config";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  PORT: z.coerce.number().default(3000),
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  FRONTEND_URL: z.string().default("http://localhost:5173"),
  JWT_SECRET: z
    .string()
    .min(32, "JWT_SECRET must be at least 32 characters long")
    .default(
      process.env.NODE_ENV === "test"
        ? "test-jwt-secret-min-32-chars-for-testing-purposes-12345"
        : "",
    ),
  JWT_EXPIRES_IN: z.string().default("15m"),
  ENCRYPTION_KEY: z
    .string()
    .refine(
      (val) => {
        const trimmed = val.trim();
        if (/^[0-9a-fA-F]{64}$/.test(trimmed)) return true;
        try {
          return Buffer.from(trimmed, "base64").length === 32;
        } catch {
          return false;
        }
      },
      "ENCRYPTION_KEY must be a 32-byte hex (64 chars) or base64 string",
    )
    .default(
      process.env.NODE_ENV === "test"
        ? "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
        : "",
    ),

  // GitHub App Configuration
  GITHUB_APP_ID: z.string().optional().default(""),
  GITHUB_APP_PRIVATE_KEY: z.string().optional().default(""),
  GITHUB_APP_NAME: z.string().default("sre-ai-app"),
  GITHUB_APP_SLUG: z.string().default("sre-ai-app"),
  GITHUB_CLIENT_ID: z.string().optional().default(""),
  GITHUB_CLIENT_SECRET: z.string().optional().default(""),
  GITHUB_CALLBACK_URL: z
    .string()
    .default("http://localhost:3000/api/v1/github/callback"),
  GITHUB_WEBHOOK_SECRET: z
    .string()
    .refine(
      (val) => process.env.NODE_ENV !== "production" || val.trim().length > 0,
      "GITHUB_WEBHOOK_SECRET is required in production",
    )
    .default(
      process.env.NODE_ENV === "test"
        ? "test-github-webhook-secret-1234567890"
        : "",
    ),

  // Platform-Managed Infrastructure Configuration
  PLATFORM_BASE_DOMAIN: z.string().default("localhost"),
  PLATFORM_DOCKER_MODE: z.enum(["local", "ssh"]).default("local"),
  PLATFORM_DOCKER_HOST: z.string().optional().default(""),
  PLATFORM_DOCKER_USER: z.string().default("ubuntu"),
  PLATFORM_DOCKER_PRIVATE_KEY: z.string().optional().default(""),
  PLATFORM_K8S_MODE: z.enum(["in-cluster", "kubeconfig"]).default("kubeconfig"),
  PLATFORM_KUBECONFIG_PATH: z.string().optional().default(""),
  PLATFORM_KUBECONFIG_BASE64: z.string().optional().default(""),

  // Container Registry Configuration
  CONTAINER_REGISTRY_URL: z.string().default("ghcr.io"),
  CONTAINER_REGISTRY_NAMESPACE: z.string().optional().default(""),
  CONTAINER_REGISTRY_USERNAME: z.string().optional().default(""),
  CONTAINER_REGISTRY_TOKEN: z.string().optional().default(""),

  // AI Failure Diagnostics (Phase 9)
  AI_PROVIDER: z.enum(["openai", "gemini", "anthropic"]).default("gemini"),
  AI_API_KEY: z.string().optional().default(""),
  AI_MODEL: z.string().optional().default(""),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error(" Invalid environment variables:");
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
