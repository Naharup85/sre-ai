import { z } from "zod";

export const createDockerServerSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  host: z.string().trim().min(1, "Host is required").max(255),
  sshPort: z.coerce.number().int().min(1).max(65535).default(22),
  sshUser: z.string().trim().min(1, "SSH user is required").max(100),
});

export const createKubernetesServerSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  namespace: z.string().trim().min(1, "Namespace is required").max(100).default("default"),
  kubeconfig: z.string().trim().min(1, "Kubeconfig is required"),
});

export const serverParamSchema = z.object({
  id: z.string().min(1, "Server ID is required"),
});

export type CreateDockerServerInput = z.infer<typeof createDockerServerSchema>;
export type CreateKubernetesServerInput = z.infer<
  typeof createKubernetesServerSchema
>;
