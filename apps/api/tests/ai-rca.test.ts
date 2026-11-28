import { describe, it, expect, beforeEach, vi } from "vitest";
import { request } from "./test-client";
import {
  mockDb,
  mockInstallationsStore,
  mockRepositoriesStore,
  resetMockUsers,
} from "./mock-db";

vi.mock("../src/db", () => ({
  db: mockDb,
}));

import app from "../src/app";
import { env } from "../src/config/env";
import {
  setMockOctokitProvider,
  setMockGitHubApp,
} from "../src/modules/github/github.client";
import { setMockDeployExecutor } from "../src/modules/deployments/docker-deployer.service";
import { setMockK8sDeployExecutor } from "../src/modules/deployments/k8s-deployer.service";
import { setMockAiAnalyzer } from "../src/modules/ai/rca.service";

async function waitFor(fn: () => Promise<boolean>, timeoutMs = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("Timed out waiting for condition");
}

describe("Phase 9: AI Deployment Diagnostics & RCA", () => {
  let userAToken: string;
  let userAId: string;
  let userBToken: string;
  let userARepoId: string;

  beforeEach(async () => {
    resetMockUsers();
    setMockDeployExecutor(null);
    setMockK8sDeployExecutor(null);
    setMockAiAnalyzer(null);

    const regA = await request(app)
      .post("/api/v1/auth/register")
      .send({
        name: "User A",
        email: "rca.user@example.com",
        password: "password-1234",
      });
    userAToken = regA.body.data.accessToken;
    userAId = regA.body.data.user.id;

    const regB = await request(app)
      .post("/api/v1/auth/register")
      .send({
        name: "User B",
        email: "rca.other@example.com",
        password: "password-5678",
      });
    userBToken = regB.body.data.accessToken;

    const instId = "inst_rec_rca";
    mockInstallationsStore.push({
      id: instId,
      userId: userAId,
      installationId: "444001",
      accountLogin: "sachin",
      accountType: "User",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    userARepoId = "repo_rec_rca";
    mockRepositoriesStore.push({
      id: userARepoId,
      userId: userAId,
      installationId: instId,
      githubRepoId: 401,
      name: "rca-app",
      fullName: "sachin/rca-app",
      ownerLogin: "sachin",
      defaultBranch: "main",
      isPrivate: false,
      htmlUrl: "https://github.com/sachin/rca-app",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    setMockGitHubApp({
      octokit: {
        rest: {
          apps: {
            getInstallation: async () => ({
              data: { id: 444001, account: { login: "sachin", type: "User" } },
            }),
          },
        },
      },
    });

    setMockOctokitProvider(async () => ({
      auth: async () => ({ token: "ghs_rca_secret_token" }),
      rest: {
        repos: {
          getCommit: async () => ({
            data: {
              sha: "cafe1234567890",
              commit: { message: "fix: build script" },
            },
          }),
        },
      },
    }) as any);
  });

  it("should automatically trigger AI RCA on deployment failure and never send secret env values to AI", async () => {
    const projRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${userAToken}`)
      .send({
        repositoryId: userARepoId,
        name: "rca-app",
        runtime: "node",
        port: 3000,
        deploymentTarget: "docker",
      });
    const projectId = projRes.body.data.project.id;

    const secretDbUrl = "postgres://admin:top_secret_password_999@db:5432/prod";
    await request(app)
      .put(`/api/v1/projects/${projectId}/env`)
      .set("Authorization", `Bearer ${userAToken}`)
      .send({
        vars: [
          { key: "DATABASE_URL", value: secretDbUrl, isSecret: true },
          { key: "PUBLIC_URL", value: "https://example.com", isSecret: false },
        ],
      });

    let capturedPrompt = "";
    let capturedEnvKeys: string[] = [];
    setMockAiAnalyzer(async (input) => {
      capturedPrompt = input.prompt;
      capturedEnvKeys = input.envKeys;
      return {
        summary: "Build failed due to missing TypeScript build script",
        rootCause: "pack build failed because npm run build exited with status 1",
        category: "build_error",
        confidence: "high",
        steps: ["Verify build script in package.json", "Update buildCommand"],
        suggestedConfigPatch: {
          buildCommand: "pnpm build",
        },
      };
    });

    setMockDeployExecutor(async (_ctx, callbacks) => {
      await callbacks.onStatus("building");
      await callbacks.onLog("npm ERR! Missing script: build\n");
      throw new Error("pack exited with code 1");
    });

    const triggerRes = await request(app)
      .post(`/api/v1/deployments/project/${projectId}`)
      .set("Authorization", `Bearer ${userAToken}`)
      .send({});
    const deploymentId = triggerRes.body.data.deployment.id;

    await waitFor(async () => {
      const check = await request(app)
        .get(`/api/v1/deployments/${deploymentId}`)
        .set("Authorization", `Bearer ${userAToken}`);
      return (
        check.body.data.deployment.status === "failed" &&
        Boolean(check.body.data.deployment.aiAnalysis)
      );
    });

    const finalRes = await request(app)
      .get(`/api/v1/deployments/${deploymentId}`)
      .set("Authorization", `Bearer ${userAToken}`);
    const analysis = finalRes.body.data.deployment.aiAnalysis;

    expect(analysis.category).toBe("build_error");
    expect(analysis.confidence).toBe("high");
    expect(analysis.suggestedConfigPatch?.buildCommand).toBe("pnpm build");
    expect(analysis.analyzedAt).toBeTruthy();

    // Verify ONLY env key names are passed, NEVER secret or plaintext env values
    expect(capturedEnvKeys).toEqual(
      expect.arrayContaining(["DATABASE_URL", "PUBLIC_URL"]),
    );
    expect(capturedPrompt).toContain("DATABASE_URL");
    expect(capturedPrompt).not.toContain(secretDbUrl);
    expect(capturedPrompt).not.toContain("top_secret_password_999");
    expect(capturedPrompt).not.toContain("https://example.com");
  });

  it("should return 503 when AI_API_KEY is missing, enforce ownership, and support manual analyze", async () => {
    const projRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${userAToken}`)
      .send({
        repositoryId: userARepoId,
        name: "rca-app",
        runtime: "python",
        port: 8000,
        deploymentTarget: "kubernetes",
      });
    const projectId = projRes.body.data.project.id;

    setMockK8sDeployExecutor(async (_ctx, callbacks) => {
      await callbacks.onStatus("deploying");
      throw new Error("CrashLoopBackOff");
    });

    const triggerRes = await request(app)
      .post(`/api/v1/deployments/project/${projectId}`)
      .set("Authorization", `Bearer ${userAToken}`)
      .send({});
    const deploymentId = triggerRes.body.data.deployment.id;

    await waitFor(async () => {
      const check = await request(app)
        .get(`/api/v1/deployments/${deploymentId}`)
        .set("Authorization", `Bearer ${userAToken}`);
      return check.body.data.deployment.status === "failed";
    });

    // Without AI_API_KEY and without mock analyzer -> 503
    const origKey = env.AI_API_KEY;
    env.AI_API_KEY = "";
    const unconfiguredRes = await request(app)
      .post(`/api/v1/deployments/${deploymentId}/analyze`)
      .set("Authorization", `Bearer ${userAToken}`)
      .send();
    expect(unconfiguredRes.status).toBe(503);
    env.AI_API_KEY = origKey;

    // Ownership check -> 404 for User B
    setMockAiAnalyzer(async () => ({
      summary: "Container crashed on startup",
      rootCause: "Missing REDIS_URL",
      category: "missing_env",
      confidence: "high",
      steps: ["Add REDIS_URL in project environment variables"],
      suggestedConfigPatch: { missingEnvKeys: ["REDIS_URL"] },
    }));

    const unauthRes = await request(app)
      .post(`/api/v1/deployments/${deploymentId}/analyze`)
      .set("Authorization", `Bearer ${userBToken}`)
      .send();
    expect(unauthRes.status).toBe(404);

    // Valid manual analyze -> 200 with aiAnalysis
    const analyzeRes = await request(app)
      .post(`/api/v1/deployments/${deploymentId}/analyze`)
      .set("Authorization", `Bearer ${userAToken}`)
      .send();
    expect(analyzeRes.status).toBe(200);
    expect(analyzeRes.body.data.deployment.aiAnalysis.category).toBe(
      "missing_env",
    );
    expect(
      analyzeRes.body.data.deployment.aiAnalysis.suggestedConfigPatch
        .missingEnvKeys,
    ).toEqual(["REDIS_URL"]);
  });
});
