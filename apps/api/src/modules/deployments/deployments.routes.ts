import { Router } from "express";
import { deploymentsController } from "./deployments.controller";
import { requireAuth } from "../../middleware/auth.middleware";
import { validateBody, validateParams } from "../../middleware/validate.middleware";
import {
  projectIdParamSchema,
  deploymentIdParamSchema,
  triggerDeploymentSchema,
} from "./deployments.validation";

const router = Router();

router.use(requireAuth);

router.get("/", deploymentsController.listAll);

router.post(
  "/project/:projectId",
  validateParams(projectIdParamSchema),
  validateBody(triggerDeploymentSchema),
  deploymentsController.trigger,
);

router.get(
  "/project/:projectId",
  validateParams(projectIdParamSchema),
  deploymentsController.listByProject,
);

router.get(
  "/:id",
  validateParams(deploymentIdParamSchema),
  deploymentsController.get,
);

router.post(
  "/:id/redeploy",
  validateParams(deploymentIdParamSchema),
  deploymentsController.redeploy,
);

router.post(
  "/:id/rollback",
  validateParams(deploymentIdParamSchema),
  deploymentsController.rollback,
);

router.post(
  "/:id/analyze",
  validateParams(deploymentIdParamSchema),
  deploymentsController.analyze,
);

export default router;
