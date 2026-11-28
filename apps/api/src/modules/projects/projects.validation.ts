import { z } from "zod";
import { normalizeRootDirectory } from "./detector.service.js";

export const rootDirectorySchema = z
  .string()
  .trim()
  .refine(
    (val) => !val.includes("..") && !val.includes("\\"),
    "Invalid rootDirectory: path traversal is not allowed",
  )
  .transform((val) => normalizeRootDirectory(val));

export const detectParamSchema = z.object({
  repositoryId: z.string().min(1, "Repository ID is required"),
});

export const detectQuerySchema = z.object({
  rootDirectory: rootDirectorySchema.optional().default("."),
});

export const createProjectSchema = z.object({
  repositoryId: z.string().min(1, "Repository ID is required"),
  name: z.string().min(1, "Name is required").max(255),
  runtime: z.enum(["node", "python", "java", "go", "php", "custom"]),
  framework: z.string().max(100).nullable().optional(),
  packageManager: z.string().max(50).nullable().optional(),
  buildCommand: z.string().nullable().optional(),
  startCommand: z.string().nullable().optional(),
  port: z.coerce.number().int().min(1).max(65535).default(3000),
  deploymentTarget: z.enum(["docker", "kubernetes"]).default("docker"),
  rootDirectory: rootDirectorySchema.optional().default("."),
  autoDeploy: z.boolean().optional().default(true),
});

export const updateProjectSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  runtime: z.enum(["node", "python", "java", "go", "php", "custom"]).optional(),
  framework: z.string().max(100).nullable().optional(),
  packageManager: z.string().max(50).nullable().optional(),
  buildCommand: z.string().nullable().optional(),
  startCommand: z.string().nullable().optional(),
  port: z.coerce.number().int().min(1).max(65535).optional(),
  deploymentTarget: z.enum(["docker", "kubernetes"]).optional(),
  rootDirectory: rootDirectorySchema.optional(),
  autoDeploy: z.boolean().optional(),
});

export const projectParamSchema = z.object({
  id: z.string().min(1, "Project ID is required"),
});

export const upsertEnvVarsSchema = z.object({
  vars: z.array(
    z.object({
      key: z
        .string()
        .trim()
        .regex(
          /^[A-Z_][A-Z0-9_]*$/,
          "Environment variable key must match ^[A-Z_][A-Z0-9_]*$",
        ),
      value: z.string().optional(),
      isSecret: z.boolean().default(true),
    }),
  ),
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
export type UpsertEnvVarsInput = z.infer<typeof upsertEnvVarsSchema>;
