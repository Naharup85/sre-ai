import { spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { Client as SshClient } from "ssh2";
import { env } from "../../config/env.js";
import type { projects } from "../../db/schema/projects.js";
import type { repositories } from "../../db/schema/repositories.js";

export type DeploymentStatus =
  | "queued"
  | "cloning"
  | "building"
  | "deploying"
  | "running"
  | "failed";

export interface DeployContext {
  deploymentId: string;
  project: typeof projects.$inferSelect;
  repository: typeof repositories.$inferSelect;
  commitSha: string;
  imageTag: string;
  hostPort: number;
  installationToken: string;
  envVars: Record<string, string>;
  skipBuild?: boolean;
}

export interface DeployCallbacks {
  onStatus: (
    status: DeploymentStatus,
    errorMessage?: string,
  ) => Promise<void>;
  onLog: (chunk: string) => Promise<void>;
  onUrl?: (deploymentUrl: string) => Promise<void>;
}

export type DeployExecutor = (
  ctx: DeployContext,
  callbacks: DeployCallbacks,
) => Promise<void>;

let mockDeployExecutor: DeployExecutor | null = null;

export function setMockDeployExecutor(executor: DeployExecutor | null) {
  mockDeployExecutor = executor;
}

export function getDeployExecutor(): DeployExecutor {
  return mockDeployExecutor ?? runPlatformDockerDeployment;
}

export function sanitizeDeploymentLog(
  text: string,
  secrets: string[],
): string {
  let sanitized = text;
  sanitized = sanitized.replace(
    /x-access-token:[^@\s]+@/g,
    "x-access-token:[REDACTED]@",
  );
  for (const secret of secrets) {
    if (secret && secret.length >= 3) {
      sanitized = sanitized.split(secret).join("[REDACTED]");
    }
  }
  return sanitized;
}

function shellQuote(val: string): string {
  return `'${val.replace(/'/g, `'\\''`)}'`;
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

function execSshCommand(
  conn: SshClient,
  command: string,
  onOutput: (chunk: string) => Promise<void>,
): Promise<void> {
  return new Promise((resolve, reject) => {
    conn.exec(command, (err, stream) => {
      if (err) return reject(err);
      let stderrBuf = "";
      let pending: Promise<void> = Promise.resolve();

      stream
        .on("data", (data: Buffer) => {
          pending = pending.then(() => onOutput(data.toString("utf8")));
        })
        .on("close", async (code: number) => {
          await pending;
          if (code === 0) resolve();
          else
            reject(
              new Error(
                stderrBuf.trim() || `Remote command exited with code ${code}`,
              ),
            );
        });

      stream.stderr.on("data", (data: Buffer) => {
        const text = data.toString("utf8");
        stderrBuf += text;
        pending = pending.then(() => onOutput(text));
      });
    });
  });
}

function writeRemoteEnvFile(
  conn: SshClient,
  remotePath: string,
  content: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
    conn.sftp((err, sftp) => {
      if (err) return reject(err);
      const stream = sftp.createWriteStream(remotePath, { mode: 0o600 });
      stream.on("error", (writeErr: Error) => {
        sftp.end();
        reject(writeErr);
      });
      stream.on("close", () => {
        sftp.end();
        resolve();
      });
      stream.end(content, "utf8");
    });
  });
}

function connectSsh(
  host: string,
  port: number,
  username: string,
  privateKey: string,
): Promise<SshClient> {
  return new Promise((resolve, reject) => {
    const conn = new SshClient();
    conn
      .on("ready", () => resolve(conn))
      .on("error", (err) => reject(err))
      .connect({
        host,
        port,
        username,
        privateKey: privateKey.replace(/\\n/g, "\n"),
        readyTimeout: 15000,
      });
  });
}

export async function runPlatformDockerDeployment(
  ctx: DeployContext,
  callbacks: DeployCallbacks,
): Promise<void> {
  const workDir = `/tmp/sre-ai-builds/${ctx.deploymentId}`;
  const containerName = `sre-ai-${ctx.project.id}`;
  const deploymentUrl = `http://${env.PLATFORM_BASE_DOMAIN}:${ctx.hostPort}`;

  const mergedEnv: Record<string, string> = {
    PORT: String(ctx.project.port),
    ...ctx.envVars,
  };
  const envFileContent =
    Object.entries(mergedEnv)
      .map(([k, v]) => `${k}=${v.replace(/\r?\n/g, " ")}`)
      .join("\n") + "\n";

  if (env.PLATFORM_DOCKER_MODE === "ssh") {
    if (!env.PLATFORM_DOCKER_HOST || !env.PLATFORM_DOCKER_PRIVATE_KEY) {
      throw new Error(
        "Platform SSH Docker mode requires PLATFORM_DOCKER_HOST and PLATFORM_DOCKER_PRIVATE_KEY",
      );
    }

    let conn: SshClient | null = null;
    try {
      await callbacks.onLog(
        "Connecting to SRE AI managed Docker host...\n",
      );
      conn = await connectSsh(
        env.PLATFORM_DOCKER_HOST,
        22,
        env.PLATFORM_DOCKER_USER,
        env.PLATFORM_DOCKER_PRIVATE_KEY,
      );

      if (!ctx.skipBuild) {
        await callbacks.onStatus("cloning");
        await callbacks.onLog(
          `Cloning ${ctx.repository.fullName} (branch: ${ctx.repository.defaultBranch})...\n`,
        );
        const cloneUrl = `https://x-access-token:${ctx.installationToken}@github.com/${ctx.repository.fullName}.git`;
        await execSshCommand(
          conn,
          `mkdir -p ${shellQuote(workDir)} && git clone --depth 1 --branch ${shellQuote(ctx.repository.defaultBranch)} ${shellQuote(cloneUrl)} ${shellQuote(`${workDir}/app`)}`,
          callbacks.onLog,
        );

        await callbacks.onStatus("building");
        const buildPath =
          ctx.project.rootDirectory === "."
            ? `${workDir}/app`
            : `${workDir}/app/${ctx.project.rootDirectory}`;
        let packCmd = `pack build ${shellQuote(ctx.imageTag)} --path ${shellQuote(buildPath)} --builder paketobuildpacks/builder-jammy-base`;
        if (ctx.project.buildCommand) {
          packCmd += ` --env ${shellQuote(`BP_NODE_RUN_SCRIPTS=${ctx.project.buildCommand}`)}`;
        }
        await callbacks.onLog(`Building image ${ctx.imageTag}...\n`);
        await execSshCommand(conn, packCmd, callbacks.onLog);
      } else {
        await execSshCommand(
          conn,
          `mkdir -p ${shellQuote(workDir)}`,
          async () => {},
        );
        await callbacks.onLog(
          `Skipping build — rolling back to existing image ${ctx.imageTag}...\n`,
        );
      }

      await callbacks.onStatus("deploying");
      await callbacks.onLog(
        "Injecting environment variables and starting container...\n",
      );
      const envFilePath = `${workDir}/.env`;
      await writeRemoteEnvFile(conn, envFilePath, envFileContent);
      await execSshCommand(
        conn,
        `docker rm -f ${shellQuote(containerName)} || true`,
        callbacks.onLog,
      );
      await execSshCommand(
        conn,
        `docker run -d --name ${shellQuote(containerName)} --restart unless-stopped --env-file ${shellQuote(envFilePath)} -p ${ctx.hostPort}:${ctx.project.port} ${shellQuote(ctx.imageTag)}`,
        callbacks.onLog,
      );

      if (callbacks.onUrl) await callbacks.onUrl(deploymentUrl);
      await callbacks.onLog(`Deployment live at ${deploymentUrl}\n`);
      await callbacks.onStatus("running");
    } finally {
      if (conn) {
        try {
          await execSshCommand(
            conn,
            `rm -rf ${shellQuote(workDir)}`,
            async () => {},
          );
        } catch {
          // ignore cleanup error
        }
        try {
          conn.end();
        } catch {
          // ignore close error
        }
      }
    }
    return;
  }

  // Local Docker mode
  try {
    await fs.mkdir(workDir, { recursive: true });
    if (!ctx.skipBuild) {
      await callbacks.onStatus("cloning");
      await callbacks.onLog(
        `Cloning ${ctx.repository.fullName} (branch: ${ctx.repository.defaultBranch})...\n`,
      );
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
      ];
      if (ctx.project.buildCommand) {
        packArgs.push(
          "--env",
          `BP_NODE_RUN_SCRIPTS=${ctx.project.buildCommand}`,
        );
      }
      await callbacks.onLog(`Building image ${ctx.imageTag}...\n`);
      await runLocalCommand("pack", packArgs, callbacks.onLog);
    } else {
      await callbacks.onLog(
        `Skipping build — rolling back to existing image ${ctx.imageTag}...\n`,
      );
    }

    await callbacks.onStatus("deploying");
    await callbacks.onLog(
      "Injecting environment variables and starting container...\n",
    );
    const envFilePath = path.join(workDir, ".env");
    await fs.writeFile(envFilePath, envFileContent, { mode: 0o600 });

    await runLocalCommand(
      "docker",
      ["rm", "-f", containerName],
      async () => {},
    ).catch(() => undefined);

    await runLocalCommand(
      "docker",
      [
        "run",
        "-d",
        "--name",
        containerName,
        "--restart",
        "unless-stopped",
        "--env-file",
        envFilePath,
        "-p",
        `${ctx.hostPort}:${ctx.project.port}`,
        ctx.imageTag,
      ],
      callbacks.onLog,
    );

    if (callbacks.onUrl) await callbacks.onUrl(deploymentUrl);
    await callbacks.onLog(`Deployment live at ${deploymentUrl}\n`);
    await callbacks.onStatus("running");
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
