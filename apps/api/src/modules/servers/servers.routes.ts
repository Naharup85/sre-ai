import { Router } from "express";
import { serversController } from "./servers.controller.js";
import { requireAuth } from "../../middleware/auth.middleware.js";
import { validateBody, validateParams } from "../../middleware/validate.middleware.js";
import {
  createDockerServerSchema,
  createKubernetesServerSchema,
  serverParamSchema,
} from "./servers.validation.js";

const router = Router();

router.use(requireAuth);

router.post(
  "/docker",
  validateBody(createDockerServerSchema),
  serversController.createDocker,
);

router.post(
  "/kubernetes",
  validateBody(createKubernetesServerSchema),
  serversController.createKubernetes,
);

router.get("/", serversController.list);

router.post(
  "/:id/test",
  validateParams(serverParamSchema),
  serversController.testConnection,
);

router.delete(
  "/:id",
  validateParams(serverParamSchema),
  serversController.delete,
);

export default router;
