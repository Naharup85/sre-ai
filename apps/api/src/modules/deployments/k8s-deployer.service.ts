import { spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as k8s from "@kubernetes/client-node";
import { env } from "../../config/env.js";
import type { DeployContext, DeployCallbacks } from "./docker-deployer.service.js";

export type K8sDeployExecutor = (
  ctx: DeployContext,
  callbacks: DeployCallbacks,
) => Promise<void>;

let mockK8sDeployExecutor: K8sDeployExecutor | null = null;

export function setMockK8sDeployExecutor(executor: K8sDeployExecutor | null) {
  mockK8sDeployExecutor = executor;
}

export function getK8sDeployExecutor(): K8sDeployExecutor {
  return mockK8sDeployExecutor ?? runPlatformK8sDeployment;
}

export function toDnsLabel(input: string, fallback = "app"): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63)
    .replace(/-+$/g, "");
  return cleaned || fallback;
}

function runLocalCommand(
  cmd: string,
  args: string[],
  onOutput: (chunk: string) => Promise<void>,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderrBuf = "";
    let pending: Promise<void> = Promise.resolve();

    child.stdout.on("data", (data: Buffer) => {
      pending = pending.then(() => onOutput(data.toString("utf8")));
    });
    child.stderr.on("data", (data: Buffer) => {
      const text = data.toString("utf8");
      stderrBuf += text;
      pending = pending.then(() => onOutput(text));
    });
    child.on("error", (err) => reject(err));
    child.on("close", async (code) => {
      await pending;
      if (code === 0) resolve();
      else
        reject(
          new Error(stderrBuf.trim() || `${cmd} exited with code ${code}`),
        );
    });
  });
}

function loadPlatformKubeConfig(): k8s.KubeConfig {
  const kc = new k8s.KubeConfig();
  if (env.PLATFORM_K8S_MODE === "in-cluster") {
    kc.loadFromCluster();
    return kc;
  }
  if (env.PLATFORM_KUBECONFIG_BASE64) {
    const decoded = Buffer.from(
      env.PLATFORM_KUBECONFIG_BASE64,
      "base64",
    ).toString("utf8");
    kc.loadFromString(decoded);
    return kc;
  }
  if (env.PLATFORM_KUBECONFIG_PATH) {
    kc.loadFromFile(env.PLATFORM_KUBECONFIG_PATH);
    return kc;
  }
  kc.loadFromDefault();
  return kc;
}

async function ensureNamespace(
  coreV1: k8s.CoreV1Api,
  namespace: string,
): Promise<void> {
  try {
    await coreV1.readNamespace({ name: namespace });
  } catch {
    await coreV1.createNamespace({
      body: {
        metadata: { name: namespace },
      },
    });
  }
}

async function upsertSecret(
  coreV1: k8s.CoreV1Api,
  namespace: string,
  name: string,
  stringData: Record<string, string>,
): Promise<void> {
  const body: k8s.V1Secret = {
    apiVersion: "v1",
    kind: "Secret",
    metadata: { name, namespace },
    type: "Opaque",
    stringData,
  };
  try {
    await coreV1.readNamespacedSecret({ name, namespace });
    await coreV1.replaceNamespacedSecret({ name, namespace, body });
  } catch {
    await coreV1.createNamespacedSecret({ namespace, body });
  }
}

async function upsertDeployment(
  appsV1: k8s.AppsV1Api,
  namespace: string,
  name: string,
  imageTag: string,
  containerPort: number,
  secretName: string,
): Promise<void> {
  const body: k8s.V1Deployment = {
    apiVersion: "apps/v1",
    kind: "Deployment",
    metadata: { name, namespace, labels: { app: name } },
    spec: {
      replicas: 1,
      strategy: {
        type: "RollingUpdate",
        rollingUpdate: {
          maxUnavailable: 0,
          maxSurge: 1,
        },
      },
      selector: { matchLabels: { app: name } },
      template: {
        metadata: { labels: { app: name } },
        spec: {
          containers: [
            {
              name,
              image: imageTag,
              ports: [{ containerPort }],
              envFrom: [{ secretRef: { name: secretName } }],
              readinessProbe: {
                tcpSocket: { port: containerPort },
                initialDelaySeconds: 5,
                periodSeconds: 5,
              },
              livenessProbe: {
                tcpSocket: { port: containerPort },
                initialDelaySeconds: 15,
                periodSeconds: 10,
              },
            },
          ],
        },
      },
    },
  };

  try {
    await appsV1.readNamespacedDeployment({ name, namespace });
    await appsV1.replaceNamespacedDeployment({ name, namespace, body });
  } catch {
    await appsV1.createNamespacedDeployment({ namespace, body });
  }
}

async function upsertService(
  coreV1: k8s.CoreV1Api,
  namespace: string,
  name: string,
  targetPort: number,
): Promise<void> {
  const body: k8s.V1Service = {
    apiVersion: "v1",
    kind: "Service",
    metadata: { name, namespace },
    spec: {
      type: "ClusterIP",
      selector: { app: name },
      ports: [
        {
          port: 80,
          targetPort,
        },
      ],
    },
  };

  try {
    await coreV1.readNamespacedService({ name, namespace });
    await coreV1.replaceNamespacedService({ name, namespace, body });
  } catch {
    await coreV1.createNamespacedService({ namespace, body });
  }
}

async function upsertIngress(
  networkingV1: k8s.NetworkingV1Api,
  namespace: string,
  name: string,
  host: string,
  serviceName: string,
): Promise<void> {
  const body: k8s.V1Ingress = {
    apiVersion: "networking.k8s.io/v1",
    kind: "Ingress",
    metadata: { name, namespace },
    spec: {
      rules: [
        {
          host,
          http: {
            paths: [
              {
                path: "/",
                pathType: "Prefix",
                backend: {
                  service: {
                    name: serviceName,
                    port: { number: 80 },
                  },
                },
              },
            ],
          },
        },
      ],
    },
  };

  try {
    await networkingV1.readNamespacedIngress({ name, namespace });
    await networkingV1.replaceNamespacedIngress({ name, namespace, body });
  } catch {
    await networkingV1.createNamespacedIngress({ namespace, body });
  }
}

async function waitForDeploymentReady(
  appsV1: k8s.AppsV1Api,
  namespace: string,
  name: string,
  timeoutMs = 120000,
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const dep = await appsV1.readNamespacedDeployment({ name, namespace });
    if ((dep.status?.readyReplicas ?? 0) >= 1) {
      return;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(
    `Timed out waiting for Kubernetes Deployment "${name}" in namespace "${namespace}" to become ready`,
  );
}

export async function runPlatformK8sDeployment(
  ctx: DeployContext,
  callbacks: DeployCallbacks,
): Promise<void> {
  const workDir = `/tmp/sre-ai-k8s-builds/${ctx.deploymentId}`;
  const projectSlug = toDnsLabel(ctx.project.name);
  const namespace = toDnsLabel(`sre-ai-${ctx.project.id.slice(0, 8)}`);
  const appName = toDnsLabel(`sre-ai-${projectSlug}`);
  const host = `${projectSlug}.${env.PLATFORM_BASE_DOMAIN}`;
  const deploymentUrl = `http://${host}`;

  if (!ctx.skipBuild) {
    try {
      // Step 1: Clone & Build/Push OCI image
      await callbacks.onStatus("cloning");
      await callbacks.onLog(
        `Cloning ${ctx.repository.fullName} (branch: ${ctx.repository.defaultBranch})...\n`,
      );
      await fs.mkdir(workDir, { recursive: true });
      const cloneUrl = `https://x-access-token:${ctx.installationToken}@github.com/${ctx.repository.fullName}.git`;
      await runLocalCommand(
        "git",
        [
          "clone",
          "--depth",
          "1",
          "--branch",
          ctx.repository.defaultBranch,
          cloneUrl,
          path.join(workDir, "app"),
        ],
        callbacks.onLog,
      );

      await callbacks.onStatus("building");
      const buildPath =
        ctx.project.rootDirectory === "."
          ? path.join(workDir, "app")
          : path.join(workDir, "app", ctx.project.rootDirectory);

      const packArgs = [
        "build",
        ctx.imageTag,
        "--path",
        buildPath,
        "--builder",
        "paketobuildpacks/builder-jammy-base",
        "--publish",
      ];
      if (ctx.project.buildCommand) {
        packArgs.push(
          "--env",
          `BP_NODE_RUN_SCRIPTS=${ctx.project.buildCommand}`,
        );
      }

      await callbacks.onLog(
        `Building and publishing image ${ctx.imageTag}...\n`,
      );
      await runLocalCommand("pack", packArgs, callbacks.onLog);
    } finally {
      await fs
        .rm(workDir, { recursive: true, force: true })
        .catch(() => undefined);
    }
  } else {
    await callbacks.onLog(
      `Skipping build — rolling back to existing image ${ctx.imageTag}...\n`,
    );
  }

  // Step 2: Apply Kubernetes resources on SRE AI's managed cluster
  await callbacks.onStatus("deploying");
  await callbacks.onLog(
    `Deploying to Kubernetes namespace "${namespace}"...\n`,
  );

  const kc = loadPlatformKubeConfig();
  const coreV1 = kc.makeApiClient(k8s.CoreV1Api);
  const appsV1 = kc.makeApiClient(k8s.AppsV1Api);
  const networkingV1 = kc.makeApiClient(k8s.NetworkingV1Api);

  await ensureNamespace(coreV1, namespace);

  const mergedEnv: Record<string, string> = {
    PORT: String(ctx.project.port),
    ...ctx.envVars,
  };
  await upsertSecret(coreV1, namespace, "app-env", mergedEnv);
  await upsertDeployment(
    appsV1,
    namespace,
    appName,
    ctx.imageTag,
    ctx.project.port,
    "app-env",
  );
  await upsertService(coreV1, namespace, appName, ctx.project.port);
  await upsertIngress(networkingV1, namespace, appName, host, appName);

  await callbacks.onLog("Waiting for rollout readiness...\n");
  await waitForDeploymentReady(appsV1, namespace, appName);

  if (callbacks.onUrl) await callbacks.onUrl(deploymentUrl);
  await callbacks.onLog(`Kubernetes deployment live at ${deploymentUrl}\n`);
  await callbacks.onStatus("running");
}
