import { eq, and, desc } from "drizzle-orm";
import { db } from "../../db/index.js";
import { deployments } from "../../db/schema/deployments.js";
import { projects } from "../../db/schema/projects.js";
import { repositories } from "../../db/schema/repositories.js";
import { githubInstallations } from "../../db/schema/github-installations.js";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import ApiError from "../../utils/errors.js";
import {
  getInstallationClient,
  getInstallationToken,
} from "../github/github.client.js";
import { getDecryptedProjectEnv } from "../projects/projects.service.js";
import {
  getDeployExecutor,
  sanitizeDeploymentLog,
  type DeploymentStatus,
} from "./docker-deployer.service.js";
import { getK8sDeployExecutor } from "./k8s-deployer.service.js";
import {
  analyzeDeploymentFailure,
  isAiConfigured,
} from "../ai/rca.service.js";
import type { TriggerDeploymentInput } from "./deployments.validation.js";

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "app"
  );
}

function buildImageTag(
  projectName: string,
  shortSha: string,
  target: string,
): string {
  const baseName = `sre-ai-${slugify(projectName)}:${shortSha}`;
  if (target === "kubernetes" && env.CONTAINER_REGISTRY_NAMESPACE) {
    return `${env.CONTAINER_REGISTRY_URL}/${env.CONTAINER_REGISTRY_NAMESPACE}/${baseName}`;
  }
  return baseName;
}

export class DeploymentsService {
  async triggerDeployment(
    userId: string,
    projectId: string,
    input: TriggerDeploymentInput,
  ) {
    // 1. Verify project ownership
    const [project] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
      .limit(1);

    if (!project) {
      throw ApiError.notFound("Project not found");
    }

    // 2. Load repository & GitHub installation
    const [repo] = await db
      .select()
      .from(repositories)
      .where(eq(repositories.id, project.repositoryId))
      .limit(1);

    if (!repo) {
      throw ApiError.notFound("Project repository not found");
    }

    const [installation] = await db
      .select()
      .from(githubInstallations)
      .where(eq(githubInstallations.id, repo.installationId))
      .limit(1);

    if (!installation) {
      throw ApiError.badRequest("GitHub installation not found");
    }

    // 3. Fetch latest commit on defaultBranch
    const [owner, repoName] = repo.fullName.split("/");
    const octokit = await getInstallationClient(
      Number(installation.installationId),
    );
    let commitSha = "HEAD";
    let commitMessage: string | null = null;
    try {
      const { data: commit } = await octokit.rest.repos.getCommit({
        owner,
        repo: repoName,
        ref: repo.defaultBranch,
      });
      commitSha = commit.sha;
      commitMessage = commit.commit?.message?.split("\n")[0] || null;
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to fetch latest commit";
      logger.warn("Could not fetch latest commit from GitHub", {
        projectId,
        fullName: repo.fullName,
        error: message,
      });
    }

    const shortSha = commitSha === "HEAD" ? "latest" : commitSha.slice(0, 7);
    const imageTag = buildImageTag(
      project.name,
      shortSha,
      project.deploymentTarget,
    );
    const hostPort = input.hostPort ?? project.port;

    const [deployment] = await db
      .insert(deployments)
      .values({
        projectId: project.id,
        serverId: null,
        commitSha,
        commitMessage,
        imageTag,
        status: "queued",
        trigger: "manual",
        githubDeliveryId: null,
        logs: "",
        hostPort,
        deploymentUrl: null,
        startedAt: new Date(),
      })
      .returning();

    logger.info("Deployment queued", {
      userId,
      projectId,
      deploymentId: deployment.id,
      target: project.deploymentTarget,
      imageTag,
    });

    void this.runDeploymentPipeline(
      deployment.id,
      project,
      repo,
      installation.installationId,
      commitSha,
      imageTag,
      hostPort,
      false,
    );

    return deployment;
  }

  async triggerWebhookDeployment(
    project: typeof projects.$inferSelect,
    repo: typeof repositories.$inferSelect,
    meta: {
      commitSha: string;
      commitMessage: string | null;
      githubDeliveryId?: string;
    },
  ) {
    const [installation] = await db
      .select()
      .from(githubInstallations)
      .where(eq(githubInstallations.id, repo.installationId))
      .limit(1);

    if (!installation) {
      throw ApiError.badRequest("GitHub installation not found");
    }

    const shortSha =
      meta.commitSha === "HEAD" ? "latest" : meta.commitSha.slice(0, 7);
    const imageTag = buildImageTag(
      project.name,
      shortSha,
      project.deploymentTarget,
    );
    const hostPort = project.port;

    const [deployment] = await db
      .insert(deployments)
      .values({
        projectId: project.id,
        serverId: null,
        commitSha: meta.commitSha,
        commitMessage: meta.commitMessage,
        imageTag,
        status: "queued",
        trigger: "webhook",
        githubDeliveryId: meta.githubDeliveryId ?? null,
        logs: "",
        hostPort,
        deploymentUrl: null,
        startedAt: new Date(),
      })
      .returning();

    logger.info("Webhook deployment queued", {
      projectId: project.id,
      deploymentId: deployment.id,
      deliveryId: meta.githubDeliveryId,
      imageTag,
    });

    void this.runDeploymentPipeline(
      deployment.id,
      project,
      repo,
      installation.installationId,
      meta.commitSha,
      imageTag,
      hostPort,
      false,
    );

    return deployment;
  }

  async redeploy(userId: string, sourceDeploymentId: string) {
    const source = await this.getDeployment(userId, sourceDeploymentId);

    const [project] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, source.projectId), eq(projects.userId, userId)))
      .limit(1);

    if (!project) throw ApiError.notFound("Project not found");

    const [repo] = await db
      .select()
      .from(repositories)
      .where(eq(repositories.id, project.repositoryId))
      .limit(1);

    if (!repo) throw ApiError.notFound("Project repository not found");

    const [installation] = await db
      .select()
      .from(githubInstallations)
      .where(eq(githubInstallations.id, repo.installationId))
      .limit(1);

    if (!installation) throw ApiError.badRequest("GitHub installation not found");

    const commitSha = source.commitSha || "HEAD";
    const shortSha = commitSha === "HEAD" ? "latest" : commitSha.slice(0, 7);
    const imageTag = buildImageTag(
      project.name,
      shortSha,
      project.deploymentTarget,
    );
    const hostPort = source.hostPort ?? project.port;

    const [deployment] = await db
      .insert(deployments)
      .values({
        projectId: project.id,
        serverId: null,
        commitSha,
        commitMessage: source.commitMessage,
        imageTag,
        status: "queued",
        trigger: "manual",
        githubDeliveryId: null,
        logs: "",
        hostPort,
        deploymentUrl: null,
        startedAt: new Date(),
      })
      .returning();

    logger.info("Redeploy queued", {
      userId,
      projectId: project.id,
      sourceDeploymentId,
      deploymentId: deployment.id,
    });

    void this.runDeploymentPipeline(
      deployment.id,
      project,
      repo,
      installation.installationId,
      commitSha,
      imageTag,
      hostPort,
      false,
    );

    return deployment;
  }

  async rollback(userId: string, sourceDeploymentId: string) {
    const source = await this.getDeployment(userId, sourceDeploymentId);

    if (!source.imageTag || source.status !== "running") {
      throw ApiError.badRequest(
        "Rollback is only supported for a deployment with a built image that succeeded",
      );
    }

    const [project] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, source.projectId), eq(projects.userId, userId)))
      .limit(1);

    if (!project) throw ApiError.notFound("Project not found");

    const [repo] = await db
      .select()
      .from(repositories)
      .where(eq(repositories.id, project.repositoryId))
      .limit(1);

    if (!repo) throw ApiError.notFound("Project repository not found");

    const [installation] = await db
      .select()
      .from(githubInstallations)
      .where(eq(githubInstallations.id, repo.installationId))
      .limit(1);

    if (!installation) throw ApiError.badRequest("GitHub installation not found");

    const hostPort = source.hostPort ?? project.port;

    const [deployment] = await db
      .insert(deployments)
      .values({
        projectId: project.id,
        serverId: null,
        commitSha: source.commitSha,
        commitMessage: source.commitMessage,
        imageTag: source.imageTag,
        status: "queued",
        trigger: "rollback",
        githubDeliveryId: null,
        logs: "",
        hostPort,
        deploymentUrl: null,
        startedAt: new Date(),
      })
      .returning();

    logger.info("Rollback queued", {
      userId,
      projectId: project.id,
      sourceDeploymentId,
      deploymentId: deployment.id,
      imageTag: source.imageTag,
    });

    void this.runDeploymentPipeline(
      deployment.id,
      project,
      repo,
      installation.installationId,
      source.commitSha || "HEAD",
      source.imageTag,
      hostPort,
      true,
    );

    return deployment;
  }

  private async runDeploymentPipeline(
    deploymentId: string,
    project: typeof projects.$inferSelect,
    repository: typeof repositories.$inferSelect,
    installationId: string,
    commitSha: string,
    imageTag: string,
    hostPort: number,
    skipBuild: boolean,
  ) {
    let accumulatedLogs = "";
    let secretsToRedact: string[] = [];

    const appendLog = async (chunk: string) => {
      const clean = sanitizeDeploymentLog(chunk, secretsToRedact);
      accumulatedLogs += clean;
      await db
        .update(deployments)
        .set({ logs: accumulatedLogs })
        .where(eq(deployments.id, deploymentId));
    };

    const setStatus = async (
      status: DeploymentStatus,
      errorMessage?: string,
    ) => {
      const isTerminal = status === "running" || status === "failed";
      await db
        .update(deployments)
        .set({
          status,
          ...(errorMessage !== undefined ? { errorMessage } : {}),
          ...(isTerminal ? { finishedAt: new Date() } : {}),
        })
        .where(eq(deployments.id, deploymentId));
    };

    const setUrl = async (deploymentUrl: string) => {
      await db
        .update(deployments)
        .set({ deploymentUrl })
        .where(eq(deployments.id, deploymentId));
    };

    try {
      const installationToken = skipBuild
        ? ""
        : await getInstallationToken(Number(installationId));
      const envVars = await getDecryptedProjectEnv(project.id);

      secretsToRedact = [
        installationToken,
        env.PLATFORM_DOCKER_PRIVATE_KEY,
        env.PLATFORM_KUBECONFIG_BASE64,
        env.CONTAINER_REGISTRY_TOKEN,
        ...Object.values(envVars),
      ].filter(Boolean);

      const executor =
        project.deploymentTarget === "kubernetes"
          ? getK8sDeployExecutor()
          : getDeployExecutor();

      await executor(
        {
          deploymentId,
          project,
          repository,
          commitSha,
          imageTag,
          hostPort,
          installationToken,
          envVars,
          skipBuild,
        },
        {
          onStatus: setStatus,
          onLog: appendLog,
          onUrl: setUrl,
        },
      );

      logger.info("Deployment completed", {
        deploymentId,
        projectId: project.id,
        target: project.deploymentTarget,
      });
    } catch (err: unknown) {
      const errorMessage =
        err instanceof Error ? err.message : "Deployment failed";
      const safeError = sanitizeDeploymentLog(errorMessage, secretsToRedact);
      await appendLog(`\nError: ${safeError}\n`);
      await setStatus("failed", safeError);
      logger.error("Deployment failed", {
        deploymentId,
        projectId: project.id,
        error: safeError,
      });

      // Non-blocking automatic AI Root Cause Analysis when configured
      if (isAiConfigured()) {
        void analyzeDeploymentFailure(deploymentId).catch((aiErr: unknown) => {
          const msg =
            aiErr instanceof Error ? aiErr.message : "AI analysis failed";
          logger.warn("Automatic AI failure analysis failed", {
            deploymentId,
            error: msg,
          });
        });
      }
    }
  }

  async analyzeDeployment(userId: string, deploymentId: string) {
    // Verify project ownership
    await this.getDeployment(userId, deploymentId);
    return analyzeDeploymentFailure(deploymentId);
  }

  async listProjectDeployments(userId: string, projectId: string) {
    const [project] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
      .limit(1);

    if (!project) {
      throw ApiError.notFound("Project not found");
    }

    const rows = await db
      .select({
        id: deployments.id,
        projectId: deployments.projectId,
        serverId: deployments.serverId,
        commitSha: deployments.commitSha,
        commitMessage: deployments.commitMessage,
        imageTag: deployments.imageTag,
        status: deployments.status,
        trigger: deployments.trigger,
        githubDeliveryId: deployments.githubDeliveryId,
        hostPort: deployments.hostPort,
        deploymentUrl: deployments.deploymentUrl,
        errorMessage: deployments.errorMessage,
        aiAnalysis: deployments.aiAnalysis,
        startedAt: deployments.startedAt,
        finishedAt: deployments.finishedAt,
        createdAt: deployments.createdAt,
      })
      .from(deployments)
      .where(eq(deployments.projectId, projectId))
      .orderBy(desc(deployments.createdAt));

    return rows;
  }

  async listUserDeployments(userId: string) {
    const userProjects = await db
      .select()
      .from(projects)
      .where(eq(projects.userId, userId));

    if (userProjects.length === 0) return [];

    const projectMap = new Map(userProjects.map((p) => [p.id, p]));
    const allRows = await db
      .select({
        id: deployments.id,
        projectId: deployments.projectId,
        serverId: deployments.serverId,
        commitSha: deployments.commitSha,
        commitMessage: deployments.commitMessage,
        imageTag: deployments.imageTag,
        status: deployments.status,
        trigger: deployments.trigger,
        githubDeliveryId: deployments.githubDeliveryId,
        hostPort: deployments.hostPort,
        deploymentUrl: deployments.deploymentUrl,
        errorMessage: deployments.errorMessage,
        aiAnalysis: deployments.aiAnalysis,
        startedAt: deployments.startedAt,
        finishedAt: deployments.finishedAt,
        createdAt: deployments.createdAt,
      })
      .from(deployments)
      .orderBy(desc(deployments.createdAt));

    return allRows
      .filter((d) => projectMap.has(d.projectId))
      .map((d) => {
        const proj = projectMap.get(d.projectId)!;
        return {
          ...d,
          projectName: proj.name,
          deploymentTarget: proj.deploymentTarget,
        };
      });
  }

  async getDeployment(userId: string, deploymentId: string) {
    const [deployment] = await db
      .select()
      .from(deployments)
      .where(eq(deployments.id, deploymentId))
      .limit(1);

    if (!deployment) {
      throw ApiError.notFound("Deployment not found");
    }

    const [project] = await db
      .select()
      .from(projects)
      .where(
        and(eq(projects.id, deployment.projectId), eq(projects.userId, userId)),
      )
      .limit(1);

    if (!project) {
      throw ApiError.notFound("Deployment not found");
    }

    return deployment;
  }
}

export const deploymentsService = new DeploymentsService();
