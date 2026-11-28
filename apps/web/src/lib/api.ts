let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export class ApiError extends Error {
  status: number;
  errors?: Record<string, string[]>;

  constructor(message: string, status: number, errors?: Record<string, string[]>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.errors = errors;
  }
}

export interface User {
  id: string;
  name: string;
  email: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuthResponseData {
  user: User;
  accessToken: string;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
  errors?: Record<string, string[]>;
}

export interface GitHubInstallation {
  id: string;
  installationId: string;
  accountLogin: string;
  accountType: string;
  createdAt: string;
}

export interface AccessibleRepository {
  id: number;
  name: string;
  fullName: string;
  ownerLogin: string;
  defaultBranch: string;
  isPrivate: boolean;
  htmlUrl: string;
  isSelected: boolean;
}

export interface SavedRepository {
  id: string;
  githubRepoId: number;
  name: string;
  fullName: string;
  ownerLogin: string;
  defaultBranch: string;
  isPrivate: boolean;
  htmlUrl: string;
  createdAt: string;
}

export interface PaginationInfo {
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

export interface AccessibleRepositoriesResponse {
  repositories: AccessibleRepository[];
  pagination?: PaginationInfo;
}

export type RuntimeType = "node" | "python" | "java" | "go" | "php" | "custom";
export type DeploymentTarget = "docker" | "kubernetes";

export interface DetectionResult {
  runtime: RuntimeType;
  framework: string | null;
  packageManager: string | null;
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

export interface CreateProjectInput {
  repositoryId: string;
  name: string;
  runtime: RuntimeType;
  framework?: string | null;
  packageManager?: string | null;
  buildCommand?: string | null;
  startCommand?: string | null;
  port: number;
  deploymentTarget: DeploymentTarget;
  rootDirectory?: string;
}

export interface UpdateProjectInput {
  name?: string;
  runtime?: RuntimeType;
  framework?: string | null;
  packageManager?: string | null;
  buildCommand?: string | null;
  startCommand?: string | null;
  port?: number;
  deploymentTarget?: DeploymentTarget;
  rootDirectory?: string;
  autoDeploy?: boolean;
  serverId?: string | null;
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
  projectName?: string;
  deploymentTarget?: DeploymentTarget;
}

export interface TriggerDeploymentInput {
  hostPort?: number;
}

const API_BASE_URL = import.meta.env.VITE_API_URL || "";

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers || {});

  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }

  const token = getAuthToken();
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const url = `${API_BASE_URL}${endpoint}`;

  const response = await fetch(url, {
    credentials: "include",
    ...options,
    headers,
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const errorMessage = data?.message || "An unexpected error occurred";
    throw new ApiError(errorMessage, response.status, data?.errors);
  }

  return data;
}

export const authApi = {
  async register(body: {
    name: string;
    email: string;
    password: string;
  }): Promise<AuthResponseData> {
    const res = await apiRequest<ApiResponse<AuthResponseData>>(
      "/api/v1/auth/register",
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
    if (!res.data) throw new Error("Missing auth response data");
    return res.data;
  },

  async login(body: {
    email: string;
    password: string;
  }): Promise<AuthResponseData> {
    const res = await apiRequest<ApiResponse<AuthResponseData>>(
      "/api/v1/auth/login",
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
    if (!res.data) throw new Error("Missing auth response data");
    return res.data;
  },

  async getMe(): Promise<User> {
    const res = await apiRequest<ApiResponse<{ user: User }>>(
      "/api/v1/auth/me",
      {
        method: "GET",
      },
    );
    if (!res.data?.user) throw new Error("Missing user data");
    return res.data.user;
  },

  async logout(): Promise<void> {
    await apiRequest<ApiResponse<void>>("/api/v1/auth/logout", {
      method: "POST",
    });
  },
};

export const githubApi = {
  async getInstallUrl(): Promise<{ url: string; state: string }> {
    const res = await apiRequest<ApiResponse<{ url: string; state: string }>>(
      "/api/v1/github/install",
    );
    if (!res.data) throw new Error("Failed to get installation URL");
    return res.data;
  },

  async getInstallation(): Promise<{
    connected: boolean;
    installation: GitHubInstallation | null;
  }> {
    const res = await apiRequest<
      ApiResponse<{
        connected: boolean;
        installation: GitHubInstallation | null;
      }>
    >("/api/v1/github/installation");
    if (!res.data) throw new Error("Failed to get installation status");
    return res.data;
  },

  async disconnect(): Promise<void> {
    await apiRequest<ApiResponse<void>>("/api/v1/github/installation", {
      method: "DELETE",
    });
  },

  async getRepositories(
    search?: string,
    page?: number,
    perPage?: number,
  ): Promise<AccessibleRepositoriesResponse> {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (page) params.set("page", String(page));
    if (perPage) params.set("per_page", String(perPage));
    const query = params.toString() ? `?${params.toString()}` : "";
    const res = await apiRequest<
      ApiResponse<{
        repositories: AccessibleRepository[];
        pagination?: PaginationInfo;
      }>
    >(`/api/v1/github/repositories${query}`);
    return {
      repositories: res.data?.repositories || [],
      pagination: res.data?.pagination,
    };
  },

  async selectRepository(repo: {
    repoId: number;
    name: string;
    fullName: string;
    ownerLogin: string;
    defaultBranch: string;
    isPrivate: boolean;
    htmlUrl: string;
  }): Promise<SavedRepository> {
    const res = await apiRequest<
      ApiResponse<{ repository: SavedRepository }>
    >("/api/v1/github/repositories/select", {
      method: "POST",
      body: JSON.stringify(repo),
    });
    if (!res.data?.repository) throw new Error("Failed to save repository");
    return res.data.repository;
  },

  async getSelectedRepositories(): Promise<SavedRepository[]> {
    const res = await apiRequest<
      ApiResponse<{ repositories: SavedRepository[] }>
    >("/api/v1/github/repositories/selected");
    return res.data?.repositories || [];
  },

  async removeSelectedRepository(id: string): Promise<void> {
    await apiRequest<ApiResponse<void>>(
      `/api/v1/github/repositories/${encodeURIComponent(id)}`,
      {
        method: "DELETE",
      },
    );
  },
};

export const projectsApi = {
  async detect(
    repositoryId: string,
    rootDirectory = ".",
  ): Promise<DetectionResult> {
    const params = new URLSearchParams();
    if (rootDirectory && rootDirectory !== ".") {
      params.set("rootDirectory", rootDirectory);
    }
    const query = params.toString() ? `?${params.toString()}` : "";
    const res = await apiRequest<ApiResponse<DetectionResult>>(
      `/api/v1/projects/detect/${encodeURIComponent(repositoryId)}${query}`,
    );
    if (!res.data) throw new Error("Failed to detect repository runtime");
    return res.data;
  },

  async create(body: CreateProjectInput): Promise<Project> {
    const res = await apiRequest<ApiResponse<{ project: Project }>>(
      "/api/v1/projects",
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
    if (!res.data?.project) throw new Error("Failed to create project");
    return res.data.project;
  },

  async list(): Promise<Project[]> {
    const res = await apiRequest<ApiResponse<{ projects: Project[] }>>(
      "/api/v1/projects",
    );
    return res.data?.projects || [];
  },

  async get(id: string): Promise<Project> {
    const res = await apiRequest<ApiResponse<{ project: Project }>>(
      `/api/v1/projects/${encodeURIComponent(id)}`,
    );
    if (!res.data?.project) throw new Error("Project not found");
    return res.data.project;
  },

  async update(id: string, body: UpdateProjectInput): Promise<Project> {
    const res = await apiRequest<ApiResponse<{ project: Project }>>(
      `/api/v1/projects/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      },
    );
    if (!res.data?.project) throw new Error("Failed to update project");
    return res.data.project;
  },

  async delete(id: string): Promise<void> {
    await apiRequest<ApiResponse<void>>(
      `/api/v1/projects/${encodeURIComponent(id)}`,
      {
        method: "DELETE",
      },
    );
  },

  async getEnv(id: string): Promise<ProjectEnvVar[]> {
    const res = await apiRequest<ApiResponse<{ envVars: ProjectEnvVar[] }>>(
      `/api/v1/projects/${encodeURIComponent(id)}/env`,
    );
    return res.data?.envVars || [];
  },

  async upsertEnv(
    id: string,
    vars: Array<{ key: string; value?: string; isSecret: boolean }>,
  ): Promise<ProjectEnvVar[]> {
    const res = await apiRequest<ApiResponse<{ envVars: ProjectEnvVar[] }>>(
      `/api/v1/projects/${encodeURIComponent(id)}/env`,
      {
        method: "PUT",
        body: JSON.stringify({ vars }),
      },
    );
    return res.data?.envVars || [];
  },
};

export const serversApi = {
  async list(): Promise<Server[]> {
    const res = await apiRequest<ApiResponse<{ servers: Server[] }>>(
      "/api/v1/servers",
    );
    return res.data?.servers || [];
  },

  async createDocker(body: {
    name: string;
    host: string;
    sshPort: number;
    sshUser: string;
  }): Promise<Server> {
    const res = await apiRequest<ApiResponse<{ server: Server }>>(
      "/api/v1/servers/docker",
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
    if (!res.data?.server) throw new Error("Failed to create Docker server");
    return res.data.server;
  },

  async createKubernetes(body: {
    name: string;
    namespace: string;
    kubeconfig: string;
  }): Promise<Server> {
    const res = await apiRequest<ApiResponse<{ server: Server }>>(
      "/api/v1/servers/kubernetes",
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
    if (!res.data?.server) {
      throw new Error("Failed to create Kubernetes cluster");
    }
    return res.data.server;
  },

  async testConnection(id: string): Promise<ServerTestResult> {
    const res = await apiRequest<ApiResponse<ServerTestResult>>(
      `/api/v1/servers/${encodeURIComponent(id)}/test`,
      {
        method: "POST",
      },
    );
    if (!res.data) throw new Error("Failed to test server connection");
    return res.data;
  },

  async delete(id: string): Promise<void> {
    await apiRequest<ApiResponse<void>>(
      `/api/v1/servers/${encodeURIComponent(id)}`,
      {
        method: "DELETE",
      },
    );
  },
};

export const deploymentsApi = {
  async listAll(): Promise<Deployment[]> {
    const res = await apiRequest<ApiResponse<{ deployments: Deployment[] }>>(
      "/api/v1/deployments",
    );
    return res.data?.deployments || [];
  },

  async trigger(
    projectId: string,
    body: TriggerDeploymentInput = {},
  ): Promise<Deployment> {
    const res = await apiRequest<ApiResponse<{ deployment: Deployment }>>(
      `/api/v1/deployments/project/${encodeURIComponent(projectId)}`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
    if (!res.data?.deployment) {
      throw new Error("Failed to trigger deployment");
    }
    return res.data.deployment;
  },

  async listByProject(projectId: string): Promise<Deployment[]> {
    const res = await apiRequest<ApiResponse<{ deployments: Deployment[] }>>(
      `/api/v1/deployments/project/${encodeURIComponent(projectId)}`,
    );
    return res.data?.deployments || [];
  },

  async get(id: string): Promise<Deployment> {
    const res = await apiRequest<ApiResponse<{ deployment: Deployment }>>(
      `/api/v1/deployments/${encodeURIComponent(id)}`,
    );
    if (!res.data?.deployment) {
      throw new Error("Deployment not found");
    }
    return res.data.deployment;
  },

  async redeploy(id: string): Promise<Deployment> {
    const res = await apiRequest<ApiResponse<{ deployment: Deployment }>>(
      `/api/v1/deployments/${encodeURIComponent(id)}/redeploy`,
      {
        method: "POST",
      },
    );
    if (!res.data?.deployment) {
      throw new Error("Failed to redeploy");
    }
    return res.data.deployment;
  },

  async rollback(id: string): Promise<Deployment> {
    const res = await apiRequest<ApiResponse<{ deployment: Deployment }>>(
      `/api/v1/deployments/${encodeURIComponent(id)}/rollback`,
      {
        method: "POST",
      },
    );
    if (!res.data?.deployment) {
      throw new Error("Failed to rollback");
    }
    return res.data.deployment;
  },

  async analyze(id: string): Promise<Deployment> {
    const res = await apiRequest<ApiResponse<{ deployment: Deployment }>>(
      `/api/v1/deployments/${encodeURIComponent(id)}/analyze`,
      {
        method: "POST",
      },
    );
    if (!res.data?.deployment) {
      throw new Error("Failed to analyze deployment");
    }
    return res.data.deployment;
  },
};
