import type { Request, Response, NextFunction } from "express";
import ApiResponse from "../../utils/response.js";
import ApiError from "../../utils/errors.js";
import { serversService } from "./servers.service.js";
import type {
  CreateDockerServerInput,
  CreateKubernetesServerInput,
} from "./servers.validation.js";

export class ServersController {
  async createDocker(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const server = await serversService.createDockerServer(
        req.user.id,
        req.body as CreateDockerServerInput,
      );
      return ApiResponse.create(
        res,
        { server },
        "Docker server created successfully",
      );
    } catch (error) {
      next(error);
    }
  }

  async createKubernetes(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const server = await serversService.createKubernetesServer(
        req.user.id,
        req.body as CreateKubernetesServerInput,
      );
      return ApiResponse.create(
        res,
        { server },
        "Kubernetes cluster added successfully",
      );
    } catch (error) {
      next(error);
    }
  }

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const serverList = await serversService.listServers(req.user.id);
      return ApiResponse.success(res, { servers: serverList });
    } catch (error) {
      next(error);
    }
  }

  async testConnection(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const result = await serversService.testConnection(
        req.user.id,
        String(req.params.id),
      );
      return ApiResponse.success(res, result, result.message);
    } catch (error) {
      next(error);
    }
  }

  async delete(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw ApiError.unAuthorized();
      const server = await serversService.deleteServer(
        req.user.id,
        String(req.params.id),
      );
      return ApiResponse.delete(
        res,
        { server },
        "Server deleted successfully",
      );
    } catch (error) {
      next(error);
    }
  }
}

export const serversController = new ServersController();
