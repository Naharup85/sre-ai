import {
  pgTable,
  uuid,
  text,
  integer,
  timestamp,
} from "drizzle-orm/pg-core";
import { projects } from "./projects";
import { servers } from "./servers";

export const deployments = pgTable("deployments", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  serverId: uuid("server_id").references(() => servers.id, {
    onDelete: "set null",
  }),
  commitSha: text("commit_sha"),
  commitMessage: text("commit_message"),
  imageTag: text("image_tag"),
  status: text("status").notNull().default("queued"), // 'queued' | 'cloning' | 'building' | 'deploying' | 'running' | 'failed'
  trigger: text("trigger").notNull().default("manual"), // 'manual' | 'webhook' | 'rollback'
  githubDeliveryId: text("github_delivery_id").unique(),
  logs: text("logs").notNull().default(""),
  hostPort: integer("host_port"),
  deploymentUrl: text("deployment_url"),
  errorMessage: text("error_message"),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
