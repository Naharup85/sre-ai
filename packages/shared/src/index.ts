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
