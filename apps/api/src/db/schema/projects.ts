import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  boolean,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import { users } from "./users.js";
import { repositories } from "./repositories.js";
import { servers } from "./servers.js";

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    runtime: varchar("runtime", { length: 50 }).notNull(), // 'node'|'python'|'java'|'go'|'php'|'custom'
    framework: varchar("framework", { length: 100 }),
    packageManager: varchar("package_manager", { length: 50 }),
    buildCommand: text("build_command"),
    startCommand: text("start_command"),
    port: integer("port").notNull().default(3000),
    deploymentTarget: varchar("deployment_target", { length: 20 })
      .notNull()
      .default("docker"), // 'docker'|'kubernetes'
    rootDirectory: text("root_directory").notNull().default("."),
    autoDeploy: boolean("auto_deploy").notNull().default(true),
    serverId: uuid("server_id").references(() => servers.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    userRepoUnique: unique("project_user_repo_unique").on(
      table.userId,
      table.repositoryId,
    ),
  }),
);
