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

function encodeBase64(str: string): string {
  return Buffer.from(str, "utf8").toString("base64");
}

describe("Projects Module & Automatic Framework Detection", () => {
  let userAToken: string;
  let userAId: string;
  let userBToken: string;
  let userARepoId: string;

  beforeEach(async () => {
    resetMockUsers();

    // Register User A
    const regA = await request(app)
      .post("/api/v1/auth/register")
      .send({
        name: "User A",
        email: "user.a@example.com",
        password: "password-1234",
      });
    userAToken = regA.body.data.accessToken;
    userAId = regA.body.data.user.id;

    // Register User B
    const regB = await request(app)
      .post("/api/v1/auth/register")
      .send({
        name: "User B",
        email: "user.b@example.com",
        password: "password-5678",
      });
    userBToken = regB.body.data.accessToken;

    // Seed installation & selected repo for User A
    const instId = "inst_rec_a";
    mockInstallationsStore.push({
      id: instId,
      userId: userAId,
      installationId: "999001",
      accountLogin: "sachin",
      accountType: "User",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    userARepoId = "repo_rec_a";
    mockRepositoriesStore.push({
      id: userARepoId,
      userId: userAId,
      installationId: instId,
      githubRepoId: 101,
      name: "sample-app",
      fullName: "sachin/sample-app",
      ownerLogin: "sachin",
      defaultBranch: "main",
      isPrivate: false,
      htmlUrl: "https://github.com/sachin/sample-app",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    setMockGitHubApp({
      octokit: {
        rest: {
          apps: {
            getInstallation: async () => ({
              data: { id: 999001, account: { login: "sachin", type: "User" } },
            }),
          },
        },
      },
    });
  });

  describe("1. Auto-Detection (GET /api/v1/projects/detect/:repositoryId)", () => {
    it("should detect Node.js + Next.js + pnpm from package.json and pnpm-lock.yaml", async () => {
      const pkgJson = JSON.stringify({
        name: "my-next-app",
        scripts: {
          build: "next build",
          start: "next start",
        },
        dependencies: {
          next: "14.2.0",
          react: "18.3.0",
        },
      });

      setMockOctokitProvider(async () => ({
        rest: {
          repos: {
            getContent: async ({ path }: { path: string }) => {
              if (path === "") {
                return {
                  data: [
                    { name: "package.json", type: "file" },
                    { name: "pnpm-lock.yaml", type: "file" },
                  ],
                };
              }
              if (path === "package.json") {
                return { data: { content: encodeBase64(pkgJson) } };
              }
              throw new Error("Not found");
            },
          },
        },
      }) as any);

      const res = await request(app)
        .get(`/api/v1/projects/detect/${userARepoId}`)
        .set("Authorization", `Bearer ${userAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual({
        runtime: "node",
        framework: "nextjs",
        packageManager: "pnpm",
        buildCommand: "next build",
        startCommand: "next start",
        suggestedPort: 3000,
        rootDirectory: ".",
        isMonorepo: false,
        candidateDirectories: [],
      });
    });

    it("should detect Python + FastAPI + pip from requirements.txt", async () => {
      const requirements = "fastapi==0.110.0\nuvicorn==0.29.0\n";

      setMockOctokitProvider(async () => ({
        rest: {
          repos: {
            getContent: async ({ path }: { path: string }) => {
              if (path === "") {
                return {
                  data: [{ name: "requirements.txt", type: "file" }],
                };
              }
              if (path === "requirements.txt") {
                return { data: { content: encodeBase64(requirements) } };
              }
              throw new Error("Not found");
            },
          },
        },
      }) as any);

      const res = await request(app)
        .get(`/api/v1/projects/detect/${userARepoId}`)
        .set("Authorization", `Bearer ${userAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        runtime: "python",
        framework: "fastapi",
        packageManager: "pip",
        buildCommand: null,
        startCommand: "uvicorn main:app --host 0.0.0.0 --port 8000",
        suggestedPort: 8000,
        rootDirectory: ".",
        isMonorepo: false,
        candidateDirectories: [],
      });
    });

    it("should detect Go from go.mod", async () => {
      setMockOctokitProvider(async () => ({
        rest: {
          repos: {
            getContent: async ({ path }: { path: string }) => {
              if (path === "") {
                return {
                  data: [
                    { name: "go.mod", type: "file" },
                    { name: "main.go", type: "file" },
                  ],
                };
              }
              throw new Error("Not found");
            },
          },
        },
      }) as any);

      const res = await request(app)
        .get(`/api/v1/projects/detect/${userARepoId}`)
        .set("Authorization", `Bearer ${userAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        runtime: "go",
        framework: null,
        packageManager: null,
        buildCommand: "go build -o app .",
        startCommand: "./app",
        suggestedPort: 8080,
        rootDirectory: ".",
        isMonorepo: false,
        candidateDirectories: [],
      });
    });

    it("should fall back to custom runtime for unknown repository structure", async () => {
      setMockOctokitProvider(async () => ({
        rest: {
          repos: {
            getContent: async ({ path }: { path: string }) => {
              if (path === "") {
                return {
                  data: [{ name: "README.md", type: "file" }],
                };
              }
              throw new Error("Not found");
            },
          },
        },
      }) as any);

      const res = await request(app)
        .get(`/api/v1/projects/detect/${userARepoId}`)
        .set("Authorization", `Bearer ${userAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        runtime: "custom",
        framework: null,
        packageManager: null,
        buildCommand: null,
        startCommand: null,
        suggestedPort: 3000,
        rootDirectory: ".",
        isMonorepo: false,
        candidateDirectories: [],
      });
    });

    it("should reject detection for repository not owned by user", async () => {
      const res = await request(app)
        .get(`/api/v1/projects/detect/${userARepoId}`)
        .set("Authorization", `Bearer ${userBToken}`);

      expect(res.status).toBe(404);
    });

    it("should detect monorepo markers and candidateDirectories, and re-detect with ?rootDirectory=apps/api", async () => {
      const apiPkgJson = JSON.stringify({
        name: "api",
        scripts: { build: "tsc", start: "node dist/server.js" },
        dependencies: { express: "4.19.0" },
      });

      setMockOctokitProvider(async () => ({
        rest: {
          git: {
            getTree: async () => ({
              data: {
                tree: [
                  { path: "pnpm-workspace.yaml", type: "blob" },
                  { path: "apps/api/package.json", type: "blob" },
                  { path: "apps/web/package.json", type: "blob" },
                  { path: "node_modules/pkg/package.json", type: "blob" },
                ],
              },
            }),
          },
          repos: {
            getContent: async ({ path }: { path: string }) => {
              if (path === "") {
                return {
                  data: [
                    { name: "pnpm-workspace.yaml", type: "file" },
                    { name: "package.json", type: "file" },
                  ],
                };
              }
              if (path === "package.json") {
                return {
                  data: {
                    content: encodeBase64(JSON.stringify({ name: "root", private: true })),
                  },
                };
              }
              if (path === "apps/api") {
                return {
                  data: [
                    { name: "package.json", type: "file" },
                    { name: "package-lock.json", type: "file" },
                  ],
                };
              }
              if (path === "apps/api/package.json") {
                return { data: { content: encodeBase64(apiPkgJson) } };
              }
              throw new Error("Not found");
            },
          },
        },
      }) as any);

      // 1. Root detection identifies monorepo and candidate directories
      const rootRes = await request(app)
        .get(`/api/v1/projects/detect/${userARepoId}`)
        .set("Authorization", `Bearer ${userAToken}`);

      expect(rootRes.status).toBe(200);
      expect(rootRes.body.data.isMonorepo).toBe(true);
      expect(rootRes.body.data.candidateDirectories).toEqual([
        "apps/api",
        "apps/web",
      ]);

      // 2. Re-detecting for apps/api inspects apps/api/package.json
      const apiRes = await request(app)
        .get(`/api/v1/projects/detect/${userARepoId}?rootDirectory=/apps/api/`)
        .set("Authorization", `Bearer ${userAToken}`);

      expect(apiRes.status).toBe(200);
      expect(apiRes.body.data).toEqual({
        runtime: "node",
        framework: "express",
        packageManager: "npm",
        buildCommand: "tsc",
        startCommand: "node dist/server.js",
        suggestedPort: 3000,
        rootDirectory: "apps/api",
        isMonorepo: false,
        candidateDirectories: [],
      });
    });

    it("should reject path traversal in rootDirectory query and project creation", async () => {
      const detectRes = await request(app)
        .get(`/api/v1/projects/detect/${userARepoId}?rootDirectory=../etc`)
        .set("Authorization", `Bearer ${userAToken}`);

      expect(detectRes.status).toBe(400);

      const createRes = await request(app)
        .post("/api/v1/projects")
        .set("Authorization", `Bearer ${userAToken}`)
        .send({
          repositoryId: userARepoId,
          name: "bad-path",
          runtime: "node",
          port: 3000,
          deploymentTarget: "docker",
          rootDirectory: "../../secret",
        });

      expect(createRes.status).toBe(400);
    });
  });

  describe("2. Project CRUD & Ownership", () => {
    it("should create, list, get, update, and delete a project", async () => {
      // Create
      const createRes = await request(app)
        .post("/api/v1/projects")
        .set("Authorization", `Bearer ${userAToken}`)
        .send({
          repositoryId: userARepoId,
          name: "sample-app",
          runtime: "node",
          framework: "nextjs",
          packageManager: "pnpm",
          buildCommand: "pnpm build",
          startCommand: "pnpm start",
          port: 3000,
          deploymentTarget: "docker",
          rootDirectory: "./apps/api/",
        });

      expect(createRes.status).toBe(201);
      expect(createRes.body.success).toBe(true);
      expect(createRes.body.data.project.rootDirectory).toBe("apps/api");
      const projectId = createRes.body.data.project.id;
      expect(projectId).toBeDefined();

      // List
      const listRes = await request(app)
        .get("/api/v1/projects")
        .set("Authorization", `Bearer ${userAToken}`);

      expect(listRes.status).toBe(200);
      expect(listRes.body.data.projects).toHaveLength(1);
      expect(listRes.body.data.projects[0].repository.fullName).toBe(
        "sachin/sample-app",
      );

      // Get single
      const getRes = await request(app)
        .get(`/api/v1/projects/${projectId}`)
        .set("Authorization", `Bearer ${userAToken}`);

      expect(getRes.status).toBe(200);
      expect(getRes.body.data.project.name).toBe("sample-app");

      // Update
      const updateRes = await request(app)
        .patch(`/api/v1/projects/${projectId}`)
        .set("Authorization", `Bearer ${userAToken}`)
        .send({
          port: 8080,
          deploymentTarget: "kubernetes",
          rootDirectory: "services/backend",
        });

      expect(updateRes.status).toBe(200);
      expect(updateRes.body.data.project.port).toBe(8080);
      expect(updateRes.body.data.project.deploymentTarget).toBe("kubernetes");
      expect(updateRes.body.data.project.rootDirectory).toBe("services/backend");

      // Delete
      const deleteRes = await request(app)
        .delete(`/api/v1/projects/${projectId}`)
        .set("Authorization", `Bearer ${userAToken}`);

      expect(deleteRes.status).toBe(200);

      const listAfterDelete = await request(app)
        .get("/api/v1/projects")
        .set("Authorization", `Bearer ${userAToken}`);

      expect(listAfterDelete.body.data.projects).toHaveLength(0);
    });

    it("should prevent duplicate project for the same repository", async () => {
      const payload = {
        repositoryId: userARepoId,
        name: "sample-app",
        runtime: "node",
        port: 3000,
        deploymentTarget: "docker",
      };

      const first = await request(app)
        .post("/api/v1/projects")
        .set("Authorization", `Bearer ${userAToken}`)
        .send(payload);
      expect(first.status).toBe(201);

      const second = await request(app)
        .post("/api/v1/projects")
        .set("Authorization", `Bearer ${userAToken}`)
        .send(payload);
      expect(second.status).toBe(409);
    });

    it("should enforce ownership on create, get, update, and delete", async () => {
      // User B cannot create a project for User A's repo
      const createRes = await request(app)
        .post("/api/v1/projects")
        .set("Authorization", `Bearer ${userBToken}`)
        .send({
          repositoryId: userARepoId,
          name: "stolen-app",
          runtime: "node",
          port: 3000,
          deploymentTarget: "docker",
        });
      expect(createRes.status).toBe(404);

      // User A creates project
      const validCreate = await request(app)
        .post("/api/v1/projects")
        .set("Authorization", `Bearer ${userAToken}`)
        .send({
          repositoryId: userARepoId,
          name: "sample-app",
          runtime: "node",
          port: 3000,
          deploymentTarget: "docker",
        });
      const projectId = validCreate.body.data.project.id;

      // User B cannot get, update, or delete User A's project
      const getRes = await request(app)
        .get(`/api/v1/projects/${projectId}`)
        .set("Authorization", `Bearer ${userBToken}`);
      expect(getRes.status).toBe(404);

      const patchRes = await request(app)
        .patch(`/api/v1/projects/${projectId}`)
        .set("Authorization", `Bearer ${userBToken}`)
        .send({ port: 9000 });
      expect(patchRes.status).toBe(404);

      const delRes = await request(app)
        .delete(`/api/v1/projects/${projectId}`)
        .set("Authorization", `Bearer ${userBToken}`);
      expect(delRes.status).toBe(404);
    });
  });

  describe("3. Server Binding & Environment Variables", () => {
    it("should bind matching serverId and reject mismatched deploymentTarget", async () => {
      // Create docker & k8s servers for User A
      const dockerSrvRes = await request(app)
        .post("/api/v1/servers/docker")
        .set("Authorization", `Bearer ${userAToken}`)
        .send({
          name: "Docker VPS",
          host: "10.0.0.2",
          sshPort: 22,
          sshUser: "ubuntu",
        });
      const dockerServerId = dockerSrvRes.body.data.server.id;

      const k8sSrvRes = await request(app)
        .post("/api/v1/servers/kubernetes")
        .set("Authorization", `Bearer ${userAToken}`)
        .send({
          name: "K8s Cluster",
          namespace: "default",
          kubeconfig: "apiVersion: v1\nkind: Config",
        });
      const k8sServerId = k8sSrvRes.body.data.server.id;

      const projRes = await request(app)
        .post("/api/v1/projects")
        .set("Authorization", `Bearer ${userAToken}`)
        .send({
          repositoryId: userARepoId,
          name: "sample-app",
          runtime: "node",
          port: 3000,
          deploymentTarget: "docker",
        });
      const projectId = projRes.body.data.project.id;

      // Mismatched server type -> 400
      const mismatchRes = await request(app)
        .patch(`/api/v1/projects/${projectId}`)
        .set("Authorization", `Bearer ${userAToken}`)
        .send({ serverId: k8sServerId });
      expect(mismatchRes.status).toBe(400);

      // Matching server type -> 200
      const matchRes = await request(app)
        .patch(`/api/v1/projects/${projectId}`)
        .set("Authorization", `Bearer ${userAToken}`)
        .send({ serverId: dockerServerId });
      expect(matchRes.status).toBe(200);
      expect(matchRes.body.data.project.serverId).toBe(dockerServerId);
    });

    it("should encrypt, mask secrets, preserve masked secrets on update, and decrypt for Phase 6", async () => {
      const { getDecryptedProjectEnv } = await import(
        "../src/modules/projects/projects.service"
      );

      const projRes = await request(app)
        .post("/api/v1/projects")
        .set("Authorization", `Bearer ${userAToken}`)
        .send({
          repositoryId: userARepoId,
          name: "sample-app",
          runtime: "node",
          port: 3000,
          deploymentTarget: "docker",
        });
      const projectId = projRes.body.data.project.id;

      // Put initial env vars
      const putRes = await request(app)
        .put(`/api/v1/projects/${projectId}/env`)
        .set("Authorization", `Bearer ${userAToken}`)
        .send({
          vars: [
            { key: "DATABASE_URL", value: "postgres://secret", isSecret: true },
            { key: "NODE_ENV", value: "production", isSecret: false },
          ],
        });

      expect(putRes.status).toBe(200);
      expect(putRes.body.data.envVars).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: "DATABASE_URL",
            value: "••••••••",
            isSecret: true,
          }),
          expect.objectContaining({
            key: "NODE_ENV",
            value: "production",
            isSecret: false,
          }),
        ]),
      );

      // Update with masked placeholder -> preserves DATABASE_URL, removes NODE_ENV, adds PORT
      const updateRes = await request(app)
        .put(`/api/v1/projects/${projectId}/env`)
        .set("Authorization", `Bearer ${userAToken}`)
        .send({
          vars: [
            { key: "DATABASE_URL", value: "••••••••", isSecret: true },
            { key: "PORT", value: "3000", isSecret: false },
          ],
        });

      expect(updateRes.status).toBe(200);
      expect(updateRes.body.data.envVars).toHaveLength(2);

      // Verify server-side decryption helper
      const decrypted = await getDecryptedProjectEnv(projectId);
      expect(decrypted).toEqual({
        DATABASE_URL: "postgres://secret",
        PORT: "3000",
      });
    });
  });
});
