import { z } from "zod";

export const projectIdParamSchema = z.object({
  projectId: z.string().min(1, "Project ID is required"),
});

export const deploymentIdParamSchema = z.object({
  id: z.string().min(1, "Deployment ID is required"),
});

export const triggerDeploymentSchema = z.object({
  hostPort: z.coerce.number().int().min(1).max(65535).optional(),
});

export type TriggerDeploymentInput = z.infer<typeof triggerDeploymentSchema>;
