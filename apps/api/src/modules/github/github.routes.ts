import { Router } from "express";
import { gitHubController } from "./github.controller.js";
import { handleGitHubWebhook } from "./github.webhook.js";
import { requireAuth } from "../../middleware/auth.middleware.js";
import {
  validate,
  validateQuery,
  validateParams,
} from "../../middleware/validate.middleware.js";
import {
  callbackQuerySchema,
  searchReposSchema,
  selectRepoSchema,
  repoParamSchema,
} from "./github.validation.js";

const router = Router();

// 1. Generate GitHub App installation URL
router.get("/install", requireAuth, gitHubController.install);

// 2. Handle GitHub App installation callback
router.get("/callback",validateQuery(callbackQuerySchema),gitHubController.callback);

// 3. Get connected installation for authenticated user
router.get("/installation", requireAuth, gitHubController.getInstallation);

// 4. Disconnect GitHub installation
router.delete("/installation", requireAuth, gitHubController.disconnect);

// 5. List accessible repositories for authenticated user's installation
router.get("/repositories",requireAuth,validateQuery(searchReposSchema),gitHubController.listRepositories);

// 6. Select and save a repository
router.post("/repositories/select",requireAuth,
  validate(selectRepoSchema),gitHubController.selectRepository);

// 7. Get user's selected repositories from database
router.get("/repositories/selected", requireAuth,gitHubController.getSelectedRepositories);

// 8. Remove a selected repository
router.delete("/repositories/:id",requireAuth,validateParams(repoParamSchema),gitHubController.removeRepository);

// 9. Public GitHub App Webhook receiver (HMAC-SHA256 verified)
router.post("/webhooks", handleGitHubWebhook);

export default router;
