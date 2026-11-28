import type { Request, Response, NextFunction } from "express";
import ApiResponse from "../../utils/response.js";
import ApiError from "../../utils/errors.js";
import { deploymentsService } from "./deployments.service.js";
import type { TriggerDeploymentInput } from "./deployments.validation.js";

export class DeploymentsController {
  async trigger(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const deployment = await deploymentsService.triggerDeployment(
        req.user.id,
        String(req.params.projectId),
        (req.body || {}) as TriggerDeploymentInput,
      );
      return ApiResponse.create(
        res,
        { deployment },
        "Deployment queued successfully",
      );
    } catch (error) {
      next(error);
    }
  }

  async listAll(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const list = await deploymentsService.listUserDeployments(req.user.id);
      return ApiResponse.success(res, { deployments: list });
    } catch (error) {
      next(error);
    }
  }

  async listByProject(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const list = await deploymentsService.listProjectDeployments(
        req.user.id,
        String(req.params.projectId),
      );
      return ApiResponse.success(res, { deployments: list });
    } catch (error) {
      next(error);
    }
  }

  async get(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const deployment = await deploymentsService.getDeployment(
        req.user.id,
        String(req.params.id),
      );
      return ApiResponse.success(res, { deployment });
    } catch (error) {
      next(error);
    }
  }

  async redeploy(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const deployment = await deploymentsService.redeploy(
        req.user.id,
        String(req.params.id),
      );
      return ApiResponse.create(
        res,
        { deployment },
        "Redeploy queued successfully",
      );
    } catch (error) {
      next(error);
    }
  }

  async rollback(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const deployment = await deploymentsService.rollback(
        req.user.id,
        String(req.params.id),
      );
      return ApiResponse.create(
        res,
        { deployment },
        "Rollback queued successfully",
      );
    } catch (error) {
      next(error);
    }
  }

  async analyze(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const deployment = await deploymentsService.analyzeDeployment(
        req.user.id,
        String(req.params.id),
      );
      return ApiResponse.success(
        res,
        { deployment },
        "AI failure analysis complete",
      );
    } catch (error) {
      next(error);
    }
  }
}

export const deploymentsController = new DeploymentsController();
