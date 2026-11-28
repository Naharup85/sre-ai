// Shared types and utilities for SRE AI

export interface User {
  id: string;
  name: string;
  email: string;
  createdAt?: string;
  updatedAt?: string;
}

export type RuntimeType = "node" | "python" | "java" | "go" | "php" | "custom";
export type DeploymentTarget = "docker" | "kubernetes";
export type FrameworkType =
  | "nextjs"
  | "express"
  | "fastify"
  | "nestjs"
  | "vite"
  | "fastapi"
  | "django"
  | "flask"
  | "spring-boot"
  | "gin"
  | "laravel";
export type PackageManagerType =
  | "pnpm"
  | "npm"
  | "yarn"
  | "pip"
  | "poetry"
  | "maven"
  | "gradle";

export interface DetectionResult {
  runtime: RuntimeType;
  framework: FrameworkType | null;
  packageManager: PackageManagerType | null;
  buildCommand: string | null;
  startCommand: string | null;
  suggestedPort: number;
  rootDirectory: string;
  isMonorepo: boolean;
  candidateDirectories: string[];
}

export interface Project {
  id: string;
  userId: string;
  repositoryId: string;
  name: string;
  runtime: RuntimeType;
  framework: string | null;
  packageManager: string | null;
  buildCommand: string | null;
  startCommand: string | null;
  port: number;
  deploymentTarget: DeploymentTarget;
  rootDirectory: string;
  autoDeploy: boolean;
  serverId: string | null;
  createdAt: string;
  updatedAt: string;
  repository: {
    id: string;
    name: string;
    fullName: string;
    ownerLogin: string;
    defaultBranch: string;
    htmlUrl: string;
    isPrivate: boolean;
  } | null;
}

export type ServerType = "docker" | "kubernetes";
export type ServerStatus = "pending" | "connected" | "error";

export interface Server {
  id: string;
  userId: string;
  name: string;
  type: ServerType;
  host: string | null;
  sshPort: number | null;
  sshUser: string | null;
  publicKey: string | null;
  namespace: string | null;
  status: ServerStatus;
  lastCheckedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ServerTestResult {
  connected: boolean;
  dockerVersion?: string;
  message: string;
}

export interface ProjectEnvVar {
  id: string;
  projectId: string;
  key: string;
  value: string;
  isSecret: boolean;
  createdAt: string;
  updatedAt: string;
}

export type DeploymentStatus =
  | "queued"
  | "cloning"
  | "building"
  | "deploying"
  | "running"
  | "failed";

export type DeploymentTrigger = "manual" | "webhook" | "rollback";

export interface DeploymentAiAnalysis {
  summary: string;
  rootCause: string;
  category:
    | "build_error"
    | "missing_env"
    | "port_mismatch"
    | "runtime_crash"
    | "k8s_rollout"
    | "unknown";
  confidence: "high" | "medium" | "low";
  steps: string[];
  suggestedConfigPatch?: {
    buildCommand?: string;
    startCommand?: string;
    port?: number;
    rootDirectory?: string;
    missingEnvKeys?: string[];
  };
  analyzedAt: string;
}

export interface Deployment {
  id: string;
  projectId: string;
  serverId: string | null;
  commitSha: string | null;
  commitMessage: string | null;
  imageTag: string | null;
  status: DeploymentStatus;
  trigger: DeploymentTrigger;
  githubDeliveryId?: string | null;
  logs?: string;
  hostPort: number | null;
  deploymentUrl: string | null;
  errorMessage: string | null;
  aiAnalysis: DeploymentAiAnalysis | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface TriggerDeploymentInput {
  hostPort?: number;
}
