import { Router } from "express";
import { projectsController } from "./projects.controller";
import { requireAuth } from "../../middleware/auth.middleware";
import {
  validateBody,
  validateParams,
  validateQuery,
} from "../../middleware/validate.middleware";
import {
  createProjectSchema,
  updateProjectSchema,
  projectParamSchema,
  detectParamSchema,
  detectQuerySchema,
} from "./projects.validation";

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

export default router;

