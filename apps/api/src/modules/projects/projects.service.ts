import { eq, and } from "drizzle-orm";
import { db } from "../../db";
import { projects } from "../../db/schema/projects";
import { repositories } from "../../db/schema/repositories";
import { githubInstallations } from "../../db/schema/github-installations";
import { servers } from "../../db/schema/servers";
import { projectEnvVars } from "../../db/schema/project-env-vars";
import { logger } from "../../config/logger";
import ApiError from "../../utils/errors";
import { encryptSecret, decryptSecret } from "../../utils/crypto";
import { detectRepository } from "./detector.service";
import type {
  CreateProjectInput,
  UpdateProjectInput,
  UpsertEnvVarsInput,
} from "./projects.validation";

const MASKED_VALUE = "••••••••";

export class ProjectsService {
  async detectForRepository(
    userId: string,
    repositoryId: string,
    rootDirectory = ".",
  ) {
    // Verify ownership
    const [repo] = await db
      .select()
      .from(repositories)
      .where(
        and(
          eq(repositories.id, repositoryId),
          eq(repositories.userId, userId),
        ),
      )
      .limit(1);

    if (!repo) {
      throw ApiError.notFound("Repository not found or not owned by user");
    }

    const [installation] = await db
      .select()
      .from(githubInstallations)
      .where(eq(githubInstallations.id, repo.installationId))
      .limit(1);

    if (!installation) {
      throw ApiError.badRequest("GitHub installation not found");
    }

    const [owner, repoName] = repo.fullName.split("/");

    logger.info("Running framework detection", {
      userId,
      repositoryId,
      fullName: repo.fullName,
      rootDirectory,
    });

    const result = await detectRepository(
      installation.installationId,
      owner,
      repoName,
      rootDirectory,
    );

    logger.info("Detection complete", {
      userId,
      repositoryId,
      runtime: result.runtime,
      framework: result.framework,
    });

    return result;
  }

  async createProject(userId: string, input: CreateProjectInput) {
    // Verify repository ownership
    const [repo] = await db
      .select()
      .from(repositories)
      .where(
        and(
          eq(repositories.id, input.repositoryId),
          eq(repositories.userId, userId),
        ),
      )
      .limit(1);

    if (!repo) {
      throw ApiError.notFound("Repository not found or not owned by user");
    }

    // Prevent duplicate projects for the same repository
    const [existing] = await db
      .select()
      .from(projects)
      .where(
        and(
          eq(projects.userId, userId),
          eq(projects.repositoryId, input.repositoryId),
        ),
      )
      .limit(1);

    if (existing) {
      throw ApiError.conflict(
        "A project is already configured for this repository",
      );
    }

    const [project] = await db
      .insert(projects)
      .values({
        userId,
        repositoryId: input.repositoryId,
        name: input.name,
        runtime: input.runtime,
        framework: input.framework ?? null,
        packageManager: input.packageManager ?? null,
        buildCommand: input.buildCommand ?? null,
        startCommand: input.startCommand ?? null,
        port: input.port,
        deploymentTarget: input.deploymentTarget,
        rootDirectory: input.rootDirectory ?? ".",
      })
      .returning();

    logger.info("Project created", {
      userId,
      projectId: project.id,
      name: project.name,
    });

    return project;
  }

  async listProjects(userId: string) {
    const projectRows = await db
      .select()
      .from(projects)
      .where(eq(projects.userId, userId));

    const userRepos = await db
      .select()
      .from(repositories)
      .where(eq(repositories.userId, userId));

    const repoMap = new Map(userRepos.map((r) => [r.id, r]));

    return projectRows.map((p) => {
      const repo = repoMap.get(p.repositoryId);
      return {
        ...p,
        repository: repo
          ? {
              id: repo.id,
              name: repo.name,
              fullName: repo.fullName,
              ownerLogin: repo.ownerLogin,
              defaultBranch: repo.defaultBranch,
              htmlUrl: repo.htmlUrl,
              isPrivate: repo.isPrivate,
            }
          : null,
      };
    });
  }

  async getProject(userId: string, projectId: string) {
    const [project] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
      .limit(1);

    if (!project) {
      throw ApiError.notFound("Project not found");
    }

    const [repo] = await db
      .select()
      .from(repositories)
      .where(eq(repositories.id, project.repositoryId))
      .limit(1);

    return {
      ...project,
      repository: repo
        ? {
            id: repo.id,
            name: repo.name,
            fullName: repo.fullName,
            ownerLogin: repo.ownerLogin,
            defaultBranch: repo.defaultBranch,
            htmlUrl: repo.htmlUrl,
            isPrivate: repo.isPrivate,
          }
        : null,
    };
  }

  async updateProject(
    userId: string,
    projectId: string,
    input: UpdateProjectInput,
  ) {
    const [existing] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
      .limit(1);

    if (!existing) {
      throw ApiError.notFound("Project not found");
    }

    const effectiveTarget = input.deploymentTarget ?? existing.deploymentTarget;

    if (input.serverId !== undefined && input.serverId !== null) {
      const [server] = await db
        .select()
        .from(servers)
        .where(and(eq(servers.id, input.serverId), eq(servers.userId, userId)))
        .limit(1);

      if (!server) {
        throw ApiError.notFound("Target server not found");
      }

      if (server.type !== effectiveTarget) {
        throw ApiError.badRequest(
          `Server type "${server.type}" does not match project deployment target "${effectiveTarget}"`,
        );
      }
    }

    const [updated] = await db
      .update(projects)
      .set({
        ...input,
        updatedAt: new Date(),
      })
      .where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
      .returning();

    logger.info("Project updated", { userId, projectId });

    return updated;
  }

  async getProjectEnvVars(userId: string, projectId: string) {
    const [project] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
      .limit(1);

    if (!project) {
      throw ApiError.notFound("Project not found");
    }

    const rows = await db
      .select()
      .from(projectEnvVars)
      .where(eq(projectEnvVars.projectId, projectId));

    return rows.map((row) => ({
      id: row.id,
      projectId: row.projectId,
      key: row.key,
      value: row.isSecret
        ? MASKED_VALUE
        : decryptSecret({
            ciphertext: row.encryptedValue,
            iv: row.iv,
            authTag: row.authTag,
          }),
      isSecret: row.isSecret,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }

  async upsertProjectEnvVars(
    userId: string,
    projectId: string,
    vars: UpsertEnvVarsInput["vars"],
  ) {
    const [project] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
      .limit(1);

    if (!project) {
      throw ApiError.notFound("Project not found");
    }

    const existingRows = await db
      .select()
      .from(projectEnvVars)
      .where(eq(projectEnvVars.projectId, projectId));

    const existingMap = new Map(existingRows.map((r) => [r.key, r]));
    const incomingKeys = new Set(vars.map((v) => v.key));

    // Delete keys removed from the list
    for (const row of existingRows) {
      if (!incomingKeys.has(row.key)) {
        await db
          .delete(projectEnvVars)
          .where(eq(projectEnvVars.id, row.id));
      }
    }

    // Upsert remaining keys
    for (const item of vars) {
      const existing = existingMap.get(item.key);
      const keepExistingSecret =
        item.value === undefined || item.value === MASKED_VALUE;

      if (existing) {
        if (keepExistingSecret) {
          await db
            .update(projectEnvVars)
            .set({
              isSecret: item.isSecret,
              updatedAt: new Date(),
            })
            .where(eq(projectEnvVars.id, existing.id));
        } else {
          const encrypted = encryptSecret(item.value!);
          await db
            .update(projectEnvVars)
            .set({
              encryptedValue: encrypted.ciphertext,
              iv: encrypted.iv,
              authTag: encrypted.authTag,
              isSecret: item.isSecret,
              updatedAt: new Date(),
            })
            .where(eq(projectEnvVars.id, existing.id));
        }
      } else {
        if (keepExistingSecret) {
          throw ApiError.badRequest(
            `Value is required for new environment variable "${item.key}"`,
          );
        }
        const encrypted = encryptSecret(item.value!);
        await db
          .insert(projectEnvVars)
          .values({
            projectId,
            key: item.key,
            encryptedValue: encrypted.ciphertext,
            iv: encrypted.iv,
            authTag: encrypted.authTag,
            isSecret: item.isSecret,
          })
          .returning();
      }
    }

    logger.info("Project environment variables updated", {
      userId,
      projectId,
      count: vars.length,
    });

    return this.getProjectEnvVars(userId, projectId);
  }

  async deleteProject(userId: string, projectId: string) {
    const [existing] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
      .limit(1);

    if (!existing) {
      throw ApiError.notFound("Project not found");
    }

    await db
      .delete(projects)
      .where(and(eq(projects.id, projectId), eq(projects.userId, userId)));

    logger.info("Project deleted", { userId, projectId });

    return existing;
  }
}

export const projectsService = new ProjectsService();

export async function getDecryptedProjectEnv(
  projectId: string,
): Promise<Record<string, string>> {
  const rows = await db
    .select()
    .from(projectEnvVars)
    .where(eq(projectEnvVars.projectId, projectId));

  const envMap: Record<string, string> = {};
  for (const row of rows) {
    envMap[row.key] = decryptSecret({
      ciphertext: row.encryptedValue,
      iv: row.iv,
      authTag: row.authTag,
    });
  }
  return envMap;
}
