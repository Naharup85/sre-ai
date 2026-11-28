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
import { setMockK8sDeployExecutor } from "../src/modules/deployments/k8s-deployer.service";

async function waitFor(fn: () => Promise<boolean>, timeoutMs = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("Timed out waiting for condition");
}

describe("Phase 7: Platform-Managed Kubernetes Deployment Engine", () => {
  let userAToken: string;
  let userAId: string;
  let userARepoId: string;

  beforeEach(async () => {
    resetMockUsers();
    setMockK8sDeployExecutor(null);

    const regA = await request(app)
      .post("/api/v1/auth/register")
      .send({
        name: "User A",
        email: "k8s.user@example.com",
        password: "password-1234",
      });
    userAToken = regA.body.data.accessToken;
    userAId = regA.body.data.user.id;

    const instId = "inst_rec_k8s";
    mockInstallationsStore.push({
      id: instId,
      userId: userAId,
      installationId: "777001",
      accountLogin: "sachin",
      accountType: "User",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    userARepoId = "repo_rec_k8s";
    mockRepositoriesStore.push({
      id: userARepoId,
      userId: userAId,
      installationId: instId,
      githubRepoId: 301,
      name: "k8s-service",
      fullName: "sachin/k8s-service",
      ownerLogin: "sachin",
      defaultBranch: "main",
      isPrivate: false,
      htmlUrl: "https://github.com/sachin/k8s-service",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    setMockGitHubApp({
      octokit: {
        rest: {
          apps: {
            getInstallation: async () => ({
              data: { id: 777001, account: { login: "sachin", type: "User" } },
            }),
          },
        },
      },
    });

    setMockOctokitProvider(async () => ({
      auth: async () => ({ token: "ghs_k8s_secret_install_token" }),
      rest: {
        repos: {
          getCommit: async () => ({
            data: {
              sha: "def9876543210abc",
              commit: { message: "feat: kubernetes readiness" },
            },
          }),
        },
      },
    }) as any);
  });

  it("should deploy kubernetes project without serverId, transition statuses, set deploymentUrl, and redact secrets", async () => {
    const projRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${userAToken}`)
      .send({
        repositoryId: userARepoId,
        name: "k8s-service",
        runtime: "node",
        port: 8080,
        deploymentTarget: "kubernetes",
      });
    const projectId = projRes.body.data.project.id;

    await request(app)
      .put(`/api/v1/projects/${projectId}/env`)
      .set("Authorization", `Bearer ${userAToken}`)
      .send({
        vars: [
          {
            key: "JWT_SECRET",
            value: "k8s_super_secret_jwt_key_value",
            isSecret: true,
          },
        ],
      });

    const statuses: string[] = [];
    setMockK8sDeployExecutor(async (ctx, callbacks) => {
      statuses.push("cloning");
      await callbacks.onStatus("cloning");
      await callbacks.onLog(
        `Cloning https://x-access-token:${ctx.installationToken}@github.com/${ctx.repository.fullName}.git\n`,
      );

      statuses.push("building");
      await callbacks.onStatus("building");
      await callbacks.onLog(
        `Publishing ${ctx.imageTag} with secret ${ctx.envVars.JWT_SECRET}\n`,
      );

      statuses.push("deploying");
      await callbacks.onStatus("deploying");
      await callbacks.onLog("Applying Secret, Deployment, Service, Ingress...\n");

      if (callbacks.onUrl) {
        await callbacks.onUrl("http://k8s-service.localhost");
      }
      statuses.push("running");
      await callbacks.onStatus("running");
    });

    const triggerRes = await request(app)
      .post(`/api/v1/deployments/project/${projectId}`)
      .set("Authorization", `Bearer ${userAToken}`)
      .send({});

    expect(triggerRes.status).toBe(201);
    expect(triggerRes.body.data.deployment.status).toBe("queued");

    const deploymentId = triggerRes.body.data.deployment.id;

    await waitFor(async () => {
      const check = await request(app)
        .get(`/api/v1/deployments/${deploymentId}`)
        .set("Authorization", `Bearer ${userAToken}`);
      return check.body.data.deployment.status === "running";
    });

    expect(statuses).toEqual(["cloning", "building", "deploying", "running"]);

    const finalRes = await request(app)
      .get(`/api/v1/deployments/${deploymentId}`)
      .set("Authorization", `Bearer ${userAToken}`);
    const dep = finalRes.body.data.deployment;
    expect(dep.status).toBe("running");
    expect(dep.deploymentUrl).toBe("http://k8s-service.localhost");
    expect(dep.logs).not.toContain("ghs_k8s_secret_install_token");
    expect(dep.logs).not.toContain("k8s_super_secret_jwt_key_value");
    expect(dep.logs).toContain("[REDACTED]");
  });

  it("should mark kubernetes deployment as failed when rollout fails", async () => {
    const projRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${userAToken}`)
      .send({
        repositoryId: userARepoId,
        name: "k8s-service",
        runtime: "go",
        port: 8080,
        deploymentTarget: "kubernetes",
      });
    const projectId = projRes.body.data.project.id;

    setMockK8sDeployExecutor(async (_ctx, callbacks) => {
      await callbacks.onStatus("deploying");
      await callbacks.onLog("Applying manifests...\n");
      throw new Error("Timed out waiting for Kubernetes Deployment rollout");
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
      "Timed out waiting for Kubernetes Deployment rollout",
    );
  });
});
