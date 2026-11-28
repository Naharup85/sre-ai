import { eq, and } from "drizzle-orm";
import { Client as SshClient } from "ssh2";
import * as k8s from "@kubernetes/client-node";
import { db } from "../../db/index.js";
import { servers } from "../../db/schema/servers.js";
import { logger } from "../../config/logger.js";
import ApiError from "../../utils/errors.js";
import {
  encryptSecret,
  decryptSecret,
  generateEd25519KeyPair,
} from "../../utils/crypto.js";
import type {
  CreateDockerServerInput,
  CreateKubernetesServerInput,
} from "./servers.validation.js";

export interface ServerTestResult {
  connected: boolean;
  dockerVersion?: string;
  message: string;
}

export type ServerTesterFn = (
  server: typeof servers.$inferSelect,
  decryptedCredential: string,
) => Promise<ServerTestResult>;

let mockServerTester: ServerTesterFn | null = null;

export function setMockServerTester(tester: ServerTesterFn | null) {
  mockServerTester = tester;
}

export function sanitizeServer(server: typeof servers.$inferSelect) {
  return {
    id: server.id,
    userId: server.userId,
    name: server.name,
    type: server.type as "docker" | "kubernetes",
    host: server.host,
    sshPort: server.sshPort,
    sshUser: server.sshUser,
    publicKey: server.publicKey,
    namespace: server.namespace,
    status: server.status as "pending" | "connected" | "error",
    lastCheckedAt: server.lastCheckedAt,
    createdAt: server.createdAt,
    updatedAt: server.updatedAt,
  };
}

async function testDockerConnection(
  host: string,
  port: number,
  username: string,
  privateKey: string,
): Promise<ServerTestResult> {
  return new Promise((resolve) => {
    const conn = new SshClient();
    let settled = false;

    const finish = (result: ServerTestResult) => {
      if (settled) return;
      settled = true;
      try {
        conn.end();
      } catch {
        // ignore close error
      }
      resolve(result);
    };

    conn
      .on("ready", () => {
        conn.exec("docker --version", (err, stream) => {
          if (err) {
            return finish({
              connected: false,
              message: `SSH connected, but failed to execute docker --version: ${err.message}`,
            });
          }
          let stdout = "";
          let stderr = "";
          stream
            .on("close", (code: number) => {
              if (code === 0 && stdout.trim()) {
                finish({
                  connected: true,
                  dockerVersion: stdout.trim(),
                  message: `Connected (${stdout.trim()})`,
                });
              } else {
                finish({
                  connected: false,
                  message:
                    stderr.trim() ||
                    `Docker check exited with code ${code}`,
                });
              }
            })
            .on("data", (data: Buffer) => {
              stdout += data.toString();
            });
          stream.stderr.on("data", (data: Buffer) => {
            stderr += data.toString();
          });
        });
      })
      .on("error", (err) => {
        finish({
          connected: false,
          message: `SSH connection failed: ${err.message}`,
        });
      })
      .connect({
        host,
        port,
        username,
        privateKey,
        readyTimeout: 10000,
      });
  });
}

async function testKubernetesConnection(
  namespace: string,
  kubeconfigYaml: string,
): Promise<ServerTestResult> {
  try {
    const kc = new k8s.KubeConfig();
    kc.loadFromString(kubeconfigYaml);
    const coreV1 = kc.makeApiClient(k8s.CoreV1Api);
    await coreV1.listNamespacedPod({ namespace });
    return {
      connected: true,
      message: `Connected to Kubernetes namespace "${namespace}"`,
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Kubernetes connection failed";
    return {
      connected: false,
      message,
    };
  }
}

export class ServersService {
  async createDockerServer(userId: string, input: CreateDockerServerInput) {
    const { publicKey, privateKey } = generateEd25519KeyPair(
      `sre-ai-${input.name.toLowerCase().replace(/[^a-z0-9-]/g, "-")}`,
    );
    const encrypted = encryptSecret(privateKey);

    const [created] = await db
      .insert(servers)
      .values({
        userId,
        name: input.name,
        type: "docker",
        host: input.host,
        sshPort: input.sshPort,
        sshUser: input.sshUser,
        publicKey,
        encryptedPrivateKey: encrypted.ciphertext,
        privateKeyIv: encrypted.iv,
        privateKeyAuthTag: encrypted.authTag,
        namespace: null,
        encryptedKubeconfig: null,
        kubeconfigIv: null,
        kubeconfigAuthTag: null,
        status: "pending",
      })
      .returning();

    logger.info("Docker server created", {
      userId,
      serverId: created.id,
      host: input.host,
    });

    return sanitizeServer(created);
  }

  async createKubernetesServer(
    userId: string,
    input: CreateKubernetesServerInput,
  ) {
    const encrypted = encryptSecret(input.kubeconfig);

    const [created] = await db
      .insert(servers)
      .values({
        userId,
        name: input.name,
        type: "kubernetes",
        host: null,
        sshPort: null,
        sshUser: null,
        publicKey: null,
        encryptedPrivateKey: null,
        privateKeyIv: null,
        privateKeyAuthTag: null,
        namespace: input.namespace,
        encryptedKubeconfig: encrypted.ciphertext,
        kubeconfigIv: encrypted.iv,
        kubeconfigAuthTag: encrypted.authTag,
        status: "pending",
      })
      .returning();

    logger.info("Kubernetes server created", {
      userId,
      serverId: created.id,
      namespace: input.namespace,
    });

    return sanitizeServer(created);
  }

  async listServers(userId: string) {
    const rows = await db
      .select()
      .from(servers)
      .where(eq(servers.userId, userId));

    return rows.map(sanitizeServer);
  }

  async testConnection(userId: string, serverId: string) {
    const [server] = await db
      .select()
      .from(servers)
      .where(and(eq(servers.id, serverId), eq(servers.userId, userId)))
      .limit(1);

    if (!server) {
      throw ApiError.notFound("Server not found");
    }

    let credential = "";
    if (server.type === "docker") {
      if (
        !server.encryptedPrivateKey ||
        !server.privateKeyIv ||
        !server.privateKeyAuthTag
      ) {
        throw ApiError.badRequest("Server SSH private key is missing");
      }
      credential = decryptSecret({
        ciphertext: server.encryptedPrivateKey,
        iv: server.privateKeyIv,
        authTag: server.privateKeyAuthTag,
      });
    } else {
      if (
        !server.encryptedKubeconfig ||
        !server.kubeconfigIv ||
        !server.kubeconfigAuthTag
      ) {
        throw ApiError.badRequest("Server kubeconfig is missing");
      }
      credential = decryptSecret({
        ciphertext: server.encryptedKubeconfig,
        iv: server.kubeconfigIv,
        authTag: server.kubeconfigAuthTag,
      });
    }

    let result: ServerTestResult;
    if (mockServerTester) {
      result = await mockServerTester(server, credential);
    } else if (server.type === "docker") {
      result = await testDockerConnection(
        server.host || "",
        server.sshPort || 22,
        server.sshUser || "root",
        credential,
      );
    } else {
      result = await testKubernetesConnection(
        server.namespace || "default",
        credential,
      );
    }

    const newStatus = result.connected ? "connected" : "error";
    const now = new Date();

    await db
      .update(servers)
      .set({
        status: newStatus,
        lastCheckedAt: now,
        updatedAt: now,
      })
      .where(and(eq(servers.id, serverId), eq(servers.userId, userId)));

    logger.info("Server connection tested", {
      userId,
      serverId,
      type: server.type,
      connected: result.connected,
    });

    return result;
  }

  async deleteServer(userId: string, serverId: string) {
    const [existing] = await db
      .select()
      .from(servers)
      .where(and(eq(servers.id, serverId), eq(servers.userId, userId)))
      .limit(1);

    if (!existing) {
      throw ApiError.notFound("Server not found");
    }

    await db
      .delete(servers)
      .where(and(eq(servers.id, serverId), eq(servers.userId, userId)));

    logger.info("Server deleted", { userId, serverId });

    return sanitizeServer(existing);
  }
}

export const serversService = new ServersService();
