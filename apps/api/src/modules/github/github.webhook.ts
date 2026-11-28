import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { eq, and } from "drizzle-orm";
import { db } from "../../db/index.js";
import { deployments } from "../../db/schema/deployments.js";
import { githubInstallations } from "../../db/schema/github-installations.js";
import { repositories } from "../../db/schema/repositories.js";
import { projects } from "../../db/schema/projects.js";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import ApiError from "../../utils/errors.js";
import ApiResponse from "../../utils/response.js";
import { deploymentsService } from "../deployments/deployments.service.js";

const WORKSPACE_LOCKFILES = new Set([
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
]);

function verifyGitHubSignature(
  rawBody: Buffer | undefined,
  signatureHeader: string | undefined,
): boolean {
  if (!env.GITHUB_WEBHOOK_SECRET) {
    return false;
  }
  if (!rawBody || !signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false;
  }

  const expected =
    "sha256=" +
    crypto
      .createHmac("sha256", env.GITHUB_WEBHOOK_SECRET)
      .update(rawBody)
      .digest("hex");

  const sigBuf = Buffer.from(signatureHeader, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(sigBuf, expBuf);
}

function collectChangedFiles(commits: any[]): string[] {
  const files = new Set<string>();
  for (const commit of commits) {
    for (const key of ["added", "modified", "removed"] as const) {
      if (Array.isArray(commit?.[key])) {
        for (const f of commit[key]) {
          if (typeof f === "string") files.add(f);
        }
      }
    }
  }
  return Array.from(files);
}

function shouldDeployForMonorepo(
  rootDirectory: string,
  changedFiles: string[],
): boolean {
  if (rootDirectory === ".") return true;
  if (changedFiles.length === 0) return false;
  const prefix = `${rootDirectory}/`;
  return changedFiles.some(
    (file) => file.startsWith(prefix) || WORKSPACE_LOCKFILES.has(file),
  );
}

export async function handleGitHubWebhook(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
    const signature = req.header("x-hub-signature-256");
    const event = req.header("x-github-event");
    const deliveryId = req.header("x-github-delivery");

    if (!verifyGitHubSignature(rawBody, signature)) {
      logger.warn("GitHub webhook signature verification failed", {
        event,
        deliveryId,
      });
      throw ApiError.unAuthorized("Invalid GitHub webhook signature");
    }

    // Idempotency check on X-GitHub-Delivery
    if (deliveryId) {
      const [existing] = await db
        .select({ id: deployments.id })
        .from(deployments)
        .where(eq(deployments.githubDeliveryId, deliveryId))
        .limit(1);

      if (existing) {
        logger.info("Duplicate GitHub webhook delivery ignored", {
          deliveryId,
          event,
        });
        return ApiResponse.success(
          res,
          { duplicate: true },
          "Delivery already processed",
        );
      }
    }

    if (event === "ping") {
      return ApiResponse.success(res, { pong: true }, "pong");
    }

    if (event === "installation") {
      const action = req.body?.action;
      const installationId = req.body?.installation?.id;
      if (action === "deleted" && installationId) {
        await db
          .delete(githubInstallations)
          .where(
            eq(githubInstallations.installationId, String(installationId)),
          );
        logger.info("GitHub installation deleted via webhook", {
          installationId: String(installationId),
        });
      }
      return ApiResponse.success(
        res,
        { handled: true },
        "Installation event processed",
      );
    }

    if (event === "push") {
      const githubRepoId = req.body?.repository?.id;
      const ref: string = req.body?.ref || "";
      const commitSha: string = req.body?.after || "HEAD";
      const commitMessage: string | null =
        req.body?.head_commit?.message?.split("\n")[0] || null;
      const changedFiles = collectChangedFiles(req.body?.commits || []);

      if (!githubRepoId) {
        return ApiResponse.success(
          res,
          { triggeredCount: 0 },
          "Missing repository ID",
        );
      }

      const matchingRepos = await db
        .select()
        .from(repositories)
        .where(eq(repositories.githubRepoId, Number(githubRepoId)));

      let triggeredCount = 0;

      for (const repo of matchingRepos) {
        const expectedRef = `refs/heads/${repo.defaultBranch}`;
        if (ref !== expectedRef) {
          continue;
        }

        const autoDeployProjects = await db
          .select()
          .from(projects)
          .where(
            and(
              eq(projects.repositoryId, repo.id),
              eq(projects.autoDeploy, true),
            ),
          );

        for (const project of autoDeployProjects) {
          if (!shouldDeployForMonorepo(project.rootDirectory, changedFiles)) {
            continue;
          }

          const deliveryForRow = triggeredCount === 0 ? deliveryId : undefined;

          await deploymentsService.triggerWebhookDeployment(project, repo, {
            commitSha,
            commitMessage,
            githubDeliveryId: deliveryForRow,
          });
          triggeredCount++;
        }
      }

      logger.info("GitHub push webhook processed", {
        deliveryId,
        githubRepoId,
        ref,
        triggeredCount,
      });

      return res.status(202).json({
        success: true,
        data: { triggeredCount },
        message: `Triggered ${triggeredCount} deployment(s)`,
      });
    }

    return ApiResponse.success(
      res,
      { ignored: true, event },
      "Event ignored",
    );
  } catch (error) {
    next(error);
  }
}
