import { eq, and, desc } from "drizzle-orm";
import { db } from "../../db";
import { deployments } from "../../db/schema/deployments";
import { projects } from "../../db/schema/projects";
import { repositories } from "../../db/schema/repositories";
import { githubInstallations } from "../../db/schema/github-installations";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import ApiError from "../../utils/errors";
import {
  getInstallationClient,
  getInstallationToken,
} from "../github/github.client";
import { getDecryptedProjectEnv } from "../projects/projects.service";
import {
  getDeployExecutor,
  sanitizeDeploymentLog,
  type DeploymentStatus,
} from "./docker-deployer.service";
import { getK8sDeployExecutor } from "./k8s-deployer.service";
import type { TriggerDeploymentInput } from "./deployments.validation";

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

    // Trigger asynchronous background pipeline on SRE AI managed infrastructure
    void this.runDeploymentPipeline(
      deployment.id,
      project,
      repo,
      installation.installationId,
      commitSha,
      imageTag,
      hostPort,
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
      const installationToken = await getInstallationToken(
        Number(installationId),
      );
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
    }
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
        hostPort: deployments.hostPort,
        deploymentUrl: deployments.deploymentUrl,
        errorMessage: deployments.errorMessage,
        startedAt: deployments.startedAt,
        finishedAt: deployments.finishedAt,
        createdAt: deployments.createdAt,
      })
      .from(deployments)
      .where(eq(deployments.projectId, projectId))
      .orderBy(desc(deployments.createdAt));

    return rows;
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
