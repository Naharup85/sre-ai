import { Router } from "express";
import { projectsController } from "./projects.controller.js";
import { requireAuth } from "../../middleware/auth.middleware.js";
import {
  validateBody,
  validateParams,
  validateQuery,
} from "../../middleware/validate.middleware.js";
import {
  createProjectSchema,
  updateProjectSchema,
  projectParamSchema,
  detectParamSchema,
  detectQuerySchema,
  upsertEnvVarsSchema,
} from "./projects.validation.js";

const router = Router();

// All routes require authentication
router.use(requireAuth);

// 1. Detect framework/runtime for a selected repository
router.get(
  "/detect/:repositoryId",
  validateParams(detectParamSchema),
  validateQuery(detectQuerySchema),
  projectsController.detect,
);

// 2. Create a new project
router.post(
  "/",
  validateBody(createProjectSchema),
  projectsController.create,
);

// 3. List all projects for the authenticated user
router.get("/", projectsController.list);

// 4. Get a single project by ID
router.get(
  "/:id",
  validateParams(projectParamSchema),
  projectsController.get,
);

// 5. Update a project
router.patch(
  "/:id",
  validateParams(projectParamSchema),
  validateBody(updateProjectSchema),
  projectsController.update,
);

// 6. Delete a project
router.delete(
  "/:id",
  validateParams(projectParamSchema),
  projectsController.delete,
);

// 7. Get project environment variables
router.get(
  "/:id/env",
  validateParams(projectParamSchema),
  projectsController.getEnv,
);

// 8. Bulk upsert/replace project environment variables
router.put(
  "/:id/env",
  validateParams(projectParamSchema),
  validateBody(upsertEnvVarsSchema),
  projectsController.upsertEnv,
);

export default router;

