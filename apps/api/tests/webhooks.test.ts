import crypto from "node:crypto";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { request } from "./test-client";
import {
  mockDb,
  mockInstallationsStore,
  mockRepositoriesStore,
  mockDeploymentsStore,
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

function signPayload(payload: object, secret = env.GITHUB_WEBHOOK_SECRET): string {
  const body = JSON.stringify(payload);
  return (
    "sha256=" +
    crypto.createHmac("sha256", secret).update(body).digest("hex")
  );
}

describe("Phase 8: GitHub Webhooks & Auto-Deploy", () => {
  let userAToken: string;
  let userAId: string;
  let repoRecordId: string;
  const githubRepoId = 555001;

  beforeEach(async () => {
    resetMockUsers();
    setMockDeployExecutor(async (_ctx, callbacks) => {
      await callbacks.onStatus("running");
    });

    const regA = await request(app)
      .post("/api/v1/auth/register")
      .send({
        name: "User A",
        email: "webhook.user@example.com",
        password: "password-1234",
      });
    userAToken = regA.body.data.accessToken;
    userAId = regA.body.data.user.id;

    const instId = "inst_rec_webhook";
    mockInstallationsStore.push({
      id: instId,
      userId: userAId,
      installationId: "666001",
      accountLogin: "sachin",
      accountType: "User",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    repoRecordId = "repo_rec_webhook";
    mockRepositoriesStore.push({
      id: repoRecordId,
      userId: userAId,
      installationId: instId,
      githubRepoId,
      name: "monorepo-app",
      fullName: "sachin/monorepo-app",
      ownerLogin: "sachin",
      defaultBranch: "main",
      isPrivate: false,
      htmlUrl: "https://github.com/sachin/monorepo-app",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    setMockGitHubApp({
      octokit: {
        rest: {
          apps: {
            getInstallation: async () => ({
              data: { id: 666001, account: { login: "sachin", type: "User" } },
            }),
          },
        },
      },
    });

    setMockOctokitProvider(async () => ({
      auth: async () => ({ token: "ghs_webhook_token" }),
      rest: {},
    }) as any);
  });

  it("should reject missing or invalid X-Hub-Signature-256 with 401", async () => {
    const payload = { zen: "Keep it logically awesome." };

    const missingSig = await request(app)
      .post("/api/v1/github/webhooks")
      .set("X-GitHub-Event", "ping")
      .set("X-GitHub-Delivery", "deliv-1")
      .send(payload);
    expect(missingSig.status).toBe(401);

    const wrongSig = await request(app)
      .post("/api/v1/github/webhooks")
      .set("X-GitHub-Event", "ping")
      .set("X-GitHub-Delivery", "deliv-2")
      .set("X-Hub-Signature-256", signPayload(payload, "wrong-secret"))
      .send(payload);
    expect(wrongSig.status).toBe(401);
  });

  it("should handle ping event with valid signature", async () => {
    const payload = { zen: "Responsive is better than fast." };
    const res = await request(app)
      .post("/api/v1/github/webhooks")
      .set("X-GitHub-Event", "ping")
      .set("X-GitHub-Delivery", "deliv-ping-1")
      .set("X-Hub-Signature-256", signPayload(payload))
      .send(payload);

    expect(res.status).toBe(200);
    expect(res.body.data.pong).toBe(true);
  });

  it("should trigger auto-deploy on push to defaultBranch and enforce X-GitHub-Delivery idempotency", async () => {
    await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${userAToken}`)
      .send({
        repositoryId: repoRecordId,
        name: "api-service",
        runtime: "node",
        port: 3000,
        deploymentTarget: "docker",
        rootDirectory: ".",
      });

    const pushPayload = {
      ref: "refs/heads/main",
      after: "1122334455667788",
      repository: { id: githubRepoId },
      head_commit: { message: "feat: auto deploy commit" },
      commits: [{ added: [], modified: ["src/index.ts"], removed: [] }],
    };

    const res1 = await request(app)
      .post("/api/v1/github/webhooks")
      .set("X-GitHub-Event", "push")
      .set("X-GitHub-Delivery", "deliv-push-1")
      .set("X-Hub-Signature-256", signPayload(pushPayload))
      .send(pushPayload);

    expect(res1.status).toBe(202);
    expect(res1.body.data.triggeredCount).toBe(1);
    expect(mockDeploymentsStore).toHaveLength(1);
    expect(mockDeploymentsStore[0].trigger).toBe("webhook");
    expect(mockDeploymentsStore[0].githubDeliveryId).toBe("deliv-push-1");

    // Duplicate delivery ID -> 200 OK and does not create a second deployment
    const res2 = await request(app)
      .post("/api/v1/github/webhooks")
      .set("X-GitHub-Event", "push")
      .set("X-GitHub-Delivery", "deliv-push-1")
      .set("X-Hub-Signature-256", signPayload(pushPayload))
      .send(pushPayload);

    expect(res2.status).toBe(200);
    expect(res2.body.data.duplicate).toBe(true);
    expect(mockDeploymentsStore).toHaveLength(1);
  });

  it("should ignore non-default branches and respect autoDeploy: false", async () => {
    const projRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${userAToken}`)
      .send({
        repositoryId: repoRecordId,
        name: "api-service",
        runtime: "node",
        port: 3000,
        deploymentTarget: "docker",
      });
    const projectId = projRes.body.data.project.id;

    // Push to feature branch -> 0 triggered
    const featurePush = {
      ref: "refs/heads/feature/test",
      after: "99887766",
      repository: { id: githubRepoId },
      commits: [{ modified: ["src/index.ts"] }],
    };
    const resBranch = await request(app)
      .post("/api/v1/github/webhooks")
      .set("X-GitHub-Event", "push")
      .set("X-GitHub-Delivery", "deliv-branch-1")
      .set("X-Hub-Signature-256", signPayload(featurePush))
      .send(featurePush);
    expect(resBranch.status).toBe(202);
    expect(resBranch.body.data.triggeredCount).toBe(0);

    // Disable autoDeploy -> push to main triggers 0
    await request(app)
      .patch(`/api/v1/projects/${projectId}`)
      .set("Authorization", `Bearer ${userAToken}`)
      .send({ autoDeploy: false });

    const mainPush = {
      ref: "refs/heads/main",
      after: "aabbccdd",
      repository: { id: githubRepoId },
      commits: [{ modified: ["src/index.ts"] }],
    };
    const resDisabled = await request(app)
      .post("/api/v1/github/webhooks")
      .set("X-GitHub-Event", "push")
      .set("X-GitHub-Delivery", "deliv-disabled-1")
      .set("X-Hub-Signature-256", signPayload(mainPush))
      .send(mainPush);
    expect(resDisabled.status).toBe(202);
    expect(resDisabled.body.data.triggeredCount).toBe(0);
  });

  it("should filter monorepo push events by project rootDirectory", async () => {
    await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${userAToken}`)
      .send({
        repositoryId: repoRecordId,
        name: "api-service",
        runtime: "node",
        port: 3000,
        deploymentTarget: "docker",
        rootDirectory: "apps/api",
      });

    // Change in apps/web only -> should NOT trigger apps/api
    const webOnlyPush = {
      ref: "refs/heads/main",
      after: "11111111",
      repository: { id: githubRepoId },
      commits: [{ modified: ["apps/web/src/App.tsx"] }],
    };
    const resWeb = await request(app)
      .post("/api/v1/github/webhooks")
      .set("X-GitHub-Event", "push")
      .set("X-GitHub-Delivery", "deliv-mono-1")
      .set("X-Hub-Signature-256", signPayload(webOnlyPush))
      .send(webOnlyPush);
    expect(resWeb.status).toBe(202);
    expect(resWeb.body.data.triggeredCount).toBe(0);

    // Change in apps/api -> SHOULD trigger apps/api
    const apiPush = {
      ref: "refs/heads/main",
      after: "22222222",
      repository: { id: githubRepoId },
      commits: [{ modified: ["apps/api/src/server.ts"] }],
    };
    const resApi = await request(app)
      .post("/api/v1/github/webhooks")
      .set("X-GitHub-Event", "push")
      .set("X-GitHub-Delivery", "deliv-mono-2")
      .set("X-Hub-Signature-256", signPayload(apiPush))
      .send(apiPush);
    expect(resApi.status).toBe(202);
    expect(resApi.body.data.triggeredCount).toBe(1);
  });
});
