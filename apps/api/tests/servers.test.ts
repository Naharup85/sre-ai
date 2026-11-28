import { describe, it, expect, beforeEach, vi } from "vitest";
import { request } from "./test-client";
import { mockDb, mockServersStore, resetMockUsers } from "./mock-db";

vi.mock("../src/db", () => ({
  db: mockDb,
}));

import app from "../src/app";
import {
  encryptSecret,
  decryptSecret,
  generateEd25519KeyPair,
} from "../src/utils/crypto";
import { setMockServerTester } from "../src/modules/servers/servers.service";

describe("Phase 5: Crypto, Servers & Clusters", () => {
  let userAToken: string;
  let userBToken: string;

  beforeEach(async () => {
    resetMockUsers();
    setMockServerTester(null);

    const regA = await request(app)
      .post("/api/v1/auth/register")
      .send({
        name: "User A",
        email: "user.a@example.com",
        password: "password-1234",
      });
    userAToken = regA.body.data.accessToken;

    const regB = await request(app)
      .post("/api/v1/auth/register")
      .send({
        name: "User B",
        email: "user.b@example.com",
        password: "password-5678",
      });
    userBToken = regB.body.data.accessToken;
  });

  describe("1. Crypto Utility", () => {
    it("should encrypt and decrypt secrets using AES-256-GCM", () => {
      const plaintext = "postgres://user:supersecret@localhost:5432/db";
      const encrypted = encryptSecret(plaintext);

      expect(encrypted.ciphertext).not.toBe(plaintext);
      expect(encrypted.iv).toBeTruthy();
      expect(encrypted.authTag).toBeTruthy();

      const decrypted = decryptSecret(encrypted);
      expect(decrypted).toBe(plaintext);
    });

    it("should generate an Ed25519 SSH keypair in OpenSSH + PEM format", () => {
      const pair = generateEd25519KeyPair("sre-ai-test");
      expect(pair.publicKey.startsWith("ssh-ed25519 ")).toBe(true);
      expect(pair.publicKey.endsWith(" sre-ai-test")).toBe(true);
      expect(pair.privateKey).toContain("-----BEGIN PRIVATE KEY-----");
    });
  });

  describe("2. Servers & Clusters API", () => {
    it("should create Docker server with SSH keypair and never leak encryptedPrivateKey", async () => {
      const res = await request(app)
        .post("/api/v1/servers/docker")
        .set("Authorization", `Bearer ${userAToken}`)
        .send({
          name: "Prod VPS",
          host: "203.0.113.10",
          sshPort: 22,
          sshUser: "ubuntu",
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      const server = res.body.data.server;
      expect(server.type).toBe("docker");
      expect(server.status).toBe("pending");
      expect(server.publicKey).toMatch(/^ssh-ed25519 /);
      expect(server.encryptedPrivateKey).toBeUndefined();
      expect(server.privateKeyIv).toBeUndefined();
      expect(server.privateKeyAuthTag).toBeUndefined();

      // Verify stored encrypted in DB
      expect(mockServersStore).toHaveLength(1);
      expect(mockServersStore[0].encryptedPrivateKey).toBeTruthy();
    });

    it("should create Kubernetes cluster and never leak encryptedKubeconfig", async () => {
      const res = await request(app)
        .post("/api/v1/servers/kubernetes")
        .set("Authorization", `Bearer ${userAToken}`)
        .send({
          name: "Prod K8s",
          namespace: "production",
          kubeconfig: "apiVersion: v1\nkind: Config\nclusters: []",
        });

      expect(res.status).toBe(201);
      const server = res.body.data.server;
      expect(server.type).toBe("kubernetes");
      expect(server.namespace).toBe("production");
      expect(server.encryptedKubeconfig).toBeUndefined();
      expect(server.kubeconfigIv).toBeUndefined();
      expect(server.kubeconfigAuthTag).toBeUndefined();
    });

    it("should test Docker and Kubernetes connectivity via mock tester and update status", async () => {
      const dockerRes = await request(app)
        .post("/api/v1/servers/docker")
        .set("Authorization", `Bearer ${userAToken}`)
        .send({
          name: "Prod VPS",
          host: "203.0.113.10",
          sshPort: 22,
          sshUser: "ubuntu",
        });
      const dockerId = dockerRes.body.data.server.id;

      setMockServerTester(async (server, decryptedCredential) => {
        expect(server.id).toBe(dockerId);
        expect(decryptedCredential).toContain("-----BEGIN PRIVATE KEY-----");
        return {
          connected: true,
          dockerVersion: "Docker version 27.0.3",
          message: "Connected (Docker version 27.0.3)",
        };
      });

      const testRes = await request(app)
        .post(`/api/v1/servers/${dockerId}/test`)
        .set("Authorization", `Bearer ${userAToken}`);

      expect(testRes.status).toBe(200);
      expect(testRes.body.data.connected).toBe(true);
      expect(testRes.body.data.dockerVersion).toBe("Docker version 27.0.3");

      const listRes = await request(app)
        .get("/api/v1/servers")
        .set("Authorization", `Bearer ${userAToken}`);
      expect(listRes.body.data.servers[0].status).toBe("connected");
    });

    it("should enforce ownership on list, test, and delete", async () => {
      const createRes = await request(app)
        .post("/api/v1/servers/docker")
        .set("Authorization", `Bearer ${userAToken}`)
        .send({
          name: "User A Server",
          host: "10.0.0.1",
          sshPort: 22,
          sshUser: "ubuntu",
        });
      const serverId = createRes.body.data.server.id;

      const listB = await request(app)
        .get("/api/v1/servers")
        .set("Authorization", `Bearer ${userBToken}`);
      expect(listB.body.data.servers).toHaveLength(0);

      const testB = await request(app)
        .post(`/api/v1/servers/${serverId}/test`)
        .set("Authorization", `Bearer ${userBToken}`);
      expect(testB.status).toBe(404);

      const delB = await request(app)
        .delete(`/api/v1/servers/${serverId}`)
        .set("Authorization", `Bearer ${userBToken}`);
      expect(delB.status).toBe(404);
    });
  });
});
