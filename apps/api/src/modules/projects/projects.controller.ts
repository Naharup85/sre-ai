import type { Request, Response, NextFunction } from "express";
import ApiResponse from "../../utils/response.js";
import ApiError from "../../utils/errors.js";
import { projectsService } from "./projects.service.js";
import type {
  CreateProjectInput,
  UpdateProjectInput,
  UpsertEnvVarsInput,
} from "./projects.validation.js";

export class ProjectsController {
  async detect(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const repositoryId = String(req.params.repositoryId);
      const rootDirectory = String(req.query.rootDirectory || ".");
      const result = await projectsService.detectForRepository(
        req.user.id,
        repositoryId,
        rootDirectory,
      );
      return ApiResponse.success(res, result, "Detection complete");
    } catch (error) {
      next(error);
    }
  }

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const project = await projectsService.createProject(
        req.user.id,
        req.body as CreateProjectInput,
      );
      return ApiResponse.create(
        res,
        { project },
        "Project created successfully",
      );
    } catch (error) {
      next(error);
    }
  }

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const projectList = await projectsService.listProjects(req.user.id);
      return ApiResponse.success(res, { projects: projectList });
    } catch (error) {
      next(error);
    }
  }

  async get(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const project = await projectsService.getProject(
        req.user.id,
        String(req.params.id),
      );
      return ApiResponse.success(res, { project });
    } catch (error) {
      next(error);
    }
  }

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const project = await projectsService.updateProject(
        req.user.id,
        String(req.params.id),
        req.body as UpdateProjectInput,
      );
      return ApiResponse.update(
        res,
        { project },
        "Project updated successfully",
      );
    } catch (error) {
      next(error);
    }
  }

  async delete(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const project = await projectsService.deleteProject(
        req.user.id,
        String(req.params.id),
      );
      return ApiResponse.delete(
        res,
        { project },
        "Project deleted successfully",
      );
    } catch (error) {
      next(error);
    }
  }

  async getEnv(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const envVars = await projectsService.getProjectEnvVars(
        req.user.id,
        String(req.params.id),
      );
      return ApiResponse.success(res, { envVars });
    } catch (error) {
      next(error);
    }
  }

  async upsertEnv(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const body = req.body as UpsertEnvVarsInput;
      const envVars = await projectsService.upsertProjectEnvVars(
        req.user.id,
        String(req.params.id),
        body.vars,
      );
      return ApiResponse.update(
        res,
        { envVars },
        "Environment variables saved successfully",
      );
    } catch (error) {
      next(error);
    }
  }
}

export const projectsController = new ProjectsController();
