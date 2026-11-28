import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { env } from "./config/env.js";
import { requestLogger } from "./middleware/logger.js";
import { errorHandler, notFoundHandler } from "./middleware/error.js";
import authRoutes from "./modules/auth/auth.routes.js";
import githubRoutes from "./modules/github/github.routes.js";
import projectsRoutes from "./modules/projects/projects.routes.js";
import serversRoutes from "./modules/servers/servers.routes.js";
import deploymentsRoutes from "./modules/deployments/deployments.routes.js";
import ApiResponse from "./utils/response.js";

const app = express();

const baseUrl = "/api/v1";

// Global middleware
app.use(
  cors({
    origin: env.FRONTEND_URL,
    credentials: true,
  }),
);
app.use(
  express.json({
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
    },
  }),
);
app.use(requestLogger);
app.use(cookieParser());
// Health check
app.get(`${baseUrl}/health`, (_req, res) => {
  ApiResponse.success(res, "SRE AI API is running");
});

// Authentication routes
app.use(`${baseUrl}/auth`, authRoutes);

// GitHub App & Repository routes
app.use(`${baseUrl}/github`, githubRoutes);

// Projects routes
app.use(`${baseUrl}/projects`, projectsRoutes);

// Servers & Clusters routes
app.use(`${baseUrl}/servers`, serversRoutes);

// Deployments routes
app.use(`${baseUrl}/deployments`, deploymentsRoutes);

// 404 handler
app.use(notFoundHandler);

// Error handler
app.use(errorHandler);

export default app;
