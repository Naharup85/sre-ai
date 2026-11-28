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
import {
  setMockOctokitProvider,
  setMockGitHubApp,
} from "../src/modules/github/github.client";
import { setMockDeployExecutor } from "../src/modules/deployments/docker-deployer.service";

async function waitFor(fn: () => Promise<boolean>, timeoutMs = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("Timed out waiting for condition");
}

describe("Phase 6: Platform-Managed Docker Deployment Engine", () => {
  let userAToken: string;
  let userAId: string;
  let userBToken: string;
  let userARepoId: string;

  beforeEach(async () => {
    resetMockUsers();
    setMockDeployExecutor(null);

    const regA = await request(app)
      .post("/api/v1/auth/register")
      .send({
        name: "User A",
        email: "user.a@example.com",
        password: "password-1234",
      });
    userAToken = regA.body.data.accessToken;
    userAId = regA.body.data.user.id;

    const regB = await request(app)
      .post("/api/v1/auth/register")
      .send({
        name: "User B",
        email: "user.b@example.com",
        password: "password-5678",
      });
    userBToken = regB.body.data.accessToken;

    const instId = "inst_rec_deploy";
    mockInstallationsStore.push({
      id: instId,
      userId: userAId,
      installationId: "888001",
      accountLogin: "sachin",
      accountType: "User",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    userARepoId = "repo_rec_deploy";
    mockRepositoriesStore.push({
      id: userARepoId,
      userId: userAId,
      installationId: instId,
      githubRepoId: 201,
      name: "demo-api",
      fullName: "sachin/demo-api",
      ownerLogin: "sachin",
      defaultBranch: "main",
      isPrivate: false,
      htmlUrl: "https://github.com/sachin/demo-api",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    setMockGitHubApp({
      octokit: {
        rest: {
          apps: {
            getInstallation: async () => ({
              data: { id: 888001, account: { login: "sachin", type: "User" } },
            }),
          },
        },
      },
    });

    setMockOctokitProvider(async () => ({
      auth: async () => ({ token: "ghs_super_secret_install_token_12345" }),
      rest: {
        repos: {
          getCommit: async () => ({
            data: {
              sha: "abc1234567890def",
              commit: { message: "feat: add health endpoint\n\ndetails" },
            },
          }),
        },
      },
    }) as any);
  });

  it("should deploy immediately without any user-created serverId, set deploymentUrl, and redact secrets/tokens", async () => {
    const projRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${userAToken}`)
      .send({
        repositoryId: userARepoId,
        name: "demo-api",
        runtime: "node",
        port: 3000,
        deploymentTarget: "docker",
      });
    const projectId = projRes.body.data.project.id;

    await request(app)
      .put(`/api/v1/projects/${projectId}/env`)
      .set("Authorization", `Bearer ${userAToken}`)
      .send({
        vars: [
          {
            key: "DATABASE_URL",
            value: "postgres://admin:super_secret_pw@db:5432/app",
            isSecret: true,
          },
        ],
      });

    const observedStatuses: string[] = [];
    setMockDeployExecutor(async (ctx, callbacks) => {
      observedStatuses.push("cloning");
      await callbacks.onStatus("cloning");
      await callbacks.onLog(
        `Cloning https://x-access-token:${ctx.installationToken}@github.com/${ctx.repository.fullName}.git\n`,
      );

      observedStatuses.push("building");
      await callbacks.onStatus("building");
      await callbacks.onLog(
        `Building ${ctx.imageTag} with env ${ctx.envVars.DATABASE_URL}\n`,
      );

      observedStatuses.push("deploying");
      await callbacks.onStatus("deploying");
      await callbacks.onLog(`Starting container on port ${ctx.hostPort}\n`);

      if (callbacks.onUrl) {
        await callbacks.onUrl(`http://localhost:${ctx.hostPort}`);
      }
      observedStatuses.push("running");
      await callbacks.onStatus("running");
    });

    const triggerRes = await request(app)
      .post(`/api/v1/deployments/project/${projectId}`)
      .set("Authorization", `Bearer ${userAToken}`)
      .send({ hostPort: 4000 });

    expect(triggerRes.status).toBe(201);
    expect(triggerRes.body.data.deployment.status).toBe("queued");
    expect(triggerRes.body.data.deployment.commitSha).toBe("abc1234567890def");
    expect(triggerRes.body.data.deployment.imageTag).toBe("sre-ai-demo-api:abc1234");
    expect(triggerRes.body.data.deployment.hostPort).toBe(4000);

    const deploymentId = triggerRes.body.data.deployment.id;

    await waitFor(async () => {
      const check = await request(app)
        .get(`/api/v1/deployments/${deploymentId}`)
        .set("Authorization", `Bearer ${userAToken}`);
      return check.body.data.deployment.status === "running";
    });

    expect(observedStatuses).toEqual(["cloning", "building", "deploying", "running"]);

    const finalRes = await request(app)
      .get(`/api/v1/deployments/${deploymentId}`)
      .set("Authorization", `Bearer ${userAToken}`);
    const dep = finalRes.body.data.deployment;
    expect(dep.status).toBe("running");
    expect(dep.deploymentUrl).toBe("http://localhost:4000");
    expect(dep.finishedAt).toBeTruthy();
    expect(dep.logs).not.toContain("ghs_super_secret_install_token_12345");
    expect(dep.logs).not.toContain("postgres://admin:super_secret_pw@db:5432/app");
    expect(dep.logs).toContain("[REDACTED]");

    // List endpoint excludes full logs
    const listRes = await request(app)
      .get(`/api/v1/deployments/project/${projectId}`)
      .set("Authorization", `Bearer ${userAToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.deployments).toHaveLength(1);
    expect(listRes.body.data.deployments[0].logs).toBeUndefined();
    expect(listRes.body.data.deployments[0].deploymentUrl).toBe(
      "http://localhost:4000",
    );

    // Ownership enforcement
    const unauthGet = await request(app)
      .get(`/api/v1/deployments/${deploymentId}`)
      .set("Authorization", `Bearer ${userBToken}`);
    expect(unauthGet.status).toBe(404);
  });

  it("should mark deployment as failed with errorMessage when executor throws", async () => {
    const projRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${userAToken}`)
      .send({
        repositoryId: userARepoId,
        name: "demo-api",
        runtime: "node",
        port: 3000,
        deploymentTarget: "docker",
      });
    const projectId = projRes.body.data.project.id;

    setMockDeployExecutor(async (_ctx, callbacks) => {
      await callbacks.onStatus("building");
      await callbacks.onLog("Running pack build...\n");
      throw new Error("Buildpack failed with exit code 1");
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

    const finalRes = await request(app)
      .get(`/api/v1/deployments/${deploymentId}`)
      .set("Authorization", `Bearer ${userAToken}`);
    expect(finalRes.body.data.deployment.status).toBe("failed");
    expect(finalRes.body.data.deployment.errorMessage).toContain(
      "Buildpack failed with exit code 1",
    );
    expect(finalRes.body.data.deployment.finishedAt).toBeTruthy();
  });

  it("should redeploy with full build and rollback without cloning/building", async () => {
    const projRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${userAToken}`)
      .send({
        repositoryId: userARepoId,
        name: "demo-api",
        runtime: "node",
        port: 3000,
        deploymentTarget: "docker",
      });
    const projectId = projRes.body.data.project.id;

    let buildCount = 0;
    setMockDeployExecutor(async (ctx, callbacks) => {
      if (!ctx.skipBuild) {
        buildCount++;
        await callbacks.onStatus("cloning");
        await callbacks.onStatus("building");
      }
      await callbacks.onStatus("deploying");
      if (callbacks.onUrl) {
        await callbacks.onUrl(`http://localhost:${ctx.hostPort}`);
      }
      await callbacks.onStatus("running");
    });

    // Initial deploy
    const firstRes = await request(app)
      .post(`/api/v1/deployments/project/${projectId}`)
      .set("Authorization", `Bearer ${userAToken}`)
      .send({ hostPort: 4000 });
    const firstId = firstRes.body.data.deployment.id;

    await waitFor(async () => {
      const check = await request(app)
        .get(`/api/v1/deployments/${firstId}`)
        .set("Authorization", `Bearer ${userAToken}`);
      return check.body.data.deployment.status === "running";
    });
    expect(buildCount).toBe(1);

    // Redeploy -> runs full clone & build
    const redeployRes = await request(app)
      .post(`/api/v1/deployments/${firstId}/redeploy`)
      .set("Authorization", `Bearer ${userAToken}`)
      .send();
    expect(redeployRes.status).toBe(201);
    expect(redeployRes.body.data.deployment.trigger).toBe("manual");
    const redeployId = redeployRes.body.data.deployment.id;

    await waitFor(async () => {
      const check = await request(app)
        .get(`/api/v1/deployments/${redeployId}`)
        .set("Authorization", `Bearer ${userAToken}`);
      return check.body.data.deployment.status === "running";
    });
    expect(buildCount).toBe(2);

    // Rollback -> skips clone & build, reuses existing imageTag
    const rollbackRes = await request(app)
      .post(`/api/v1/deployments/${firstId}/rollback`)
      .set("Authorization", `Bearer ${userAToken}`)
      .send();
    expect(rollbackRes.status).toBe(201);
    expect(rollbackRes.body.data.deployment.trigger).toBe("rollback");
    expect(rollbackRes.body.data.deployment.imageTag).toBe(
      firstRes.body.data.deployment.imageTag,
    );
    const rollbackId = rollbackRes.body.data.deployment.id;

    await waitFor(async () => {
      const check = await request(app)
        .get(`/api/v1/deployments/${rollbackId}`)
        .set("Authorization", `Bearer ${userAToken}`);
      return check.body.data.deployment.status === "running";
    });
    // buildCount did NOT increment during rollback
    expect(buildCount).toBe(2);
  });
});
