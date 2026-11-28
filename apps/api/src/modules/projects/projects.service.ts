import { eq, and } from "drizzle-orm";
import { db } from "../../db";
import { projects } from "../../db/schema/projects";
import { repositories } from "../../db/schema/repositories";
import { githubInstallations } from "../../db/schema/github-installations";
import { logger } from "../../config/logger";
import ApiError from "../../utils/errors";
import { detectRepository } from "./detector.service";
import type { CreateProjectInput, UpdateProjectInput } from "./projects.validation";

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
