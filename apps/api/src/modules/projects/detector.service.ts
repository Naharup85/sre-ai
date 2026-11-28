import { getInstallationClient } from "../github/github.client.js";
import { logger } from "../../config/logger.js";

export type RuntimeType = "node" | "python" | "java" | "go" | "php" | "custom";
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
  | "laravel"
  | null;
export type PackageManagerType =
  | "pnpm"
  | "npm"
  | "yarn"
  | "pip"
  | "poetry"
  | "maven"
  | "gradle"
  | null;

export interface DetectionResult {
  runtime: RuntimeType;
  framework: FrameworkType;
  packageManager: PackageManagerType;
  buildCommand: string | null;
  startCommand: string | null;
  suggestedPort: number;
  rootDirectory: string;
  isMonorepo: boolean;
  candidateDirectories: string[];
}

interface RepoContentItem {
  name: string;
  type: string;
  download_url: string | null;
}

const MANIFEST_FILES = new Set([
  "package.json",
  "requirements.txt",
  "pyproject.toml",
  "pom.xml",
  "build.gradle",
  "go.mod",
  "composer.json",
]);

const MONOREPO_MARKERS = new Set([
  "pnpm-workspace.yaml",
  "turbo.json",
  "nx.json",
  "lerna.json",
]);

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  "target",
  "vendor",
  "__pycache__",
  ".venv",
]);

export function normalizeRootDirectory(raw?: string): string {
  if (!raw) return ".";
  let cleaned = raw.trim().replace(/^\/+|\/+$/g, "");
  while (cleaned.startsWith("./")) {
    cleaned = cleaned.slice(2);
  }
  cleaned = cleaned.replace(/^\/+|\/+$/g, "");
  return cleaned === "" || cleaned === "." ? "." : cleaned;
}

function joinRepoPath(rootDir: string, fileName: string): string {
  return rootDir === "." ? fileName : `${rootDir}/${fileName}`;
}

async function fetchFileContent(
  octokit: any,
  owner: string,
  repo: string,
  filePath: string,
): Promise<string | null> {
  try {
    const { data } = await octokit.rest.repos.getContent({
      owner,
      repo,
      path: filePath,
    });
    if ("content" in data && data.content) {
      return Buffer.from(data.content, "base64").toString("utf8");
    }
  } catch {
    // file doesn't exist or cannot be read
  }
  return null;
}

function detectNodeFramework(deps: Record<string, string>): FrameworkType {
  if ("next" in deps) return "nextjs";
  if ("@nestjs/core" in deps) return "nestjs";
  if ("fastify" in deps) return "fastify";
  if ("vite" in deps) return "vite";
  if ("express" in deps) return "express";
  return null;
}

function detectNodePackageManager(files: string[]): PackageManagerType {
  if (files.includes("pnpm-lock.yaml")) return "pnpm";
  if (files.includes("yarn.lock")) return "yarn";
  if (files.includes("package-lock.json")) return "npm";
  return "npm";
}

function detectNodePort(framework: FrameworkType): number {
  if (framework === "vite") return 5173;
  return 3000;
}

async function detectNode(
  octokit: any,
  owner: string,
  repo: string,
  files: string[],
  rootDir: string,
): Promise<{ result: Omit<DetectionResult, "rootDirectory" | "isMonorepo" | "candidateDirectories">; hasWorkspaces: boolean }> {
  const pkgContent = await fetchFileContent(
    octokit,
    owner,
    repo,
    joinRepoPath(rootDir, "package.json"),
  );
  let buildCommand: string | null = null;
  let startCommand: string | null = null;
  let framework: FrameworkType = null;
  let hasWorkspaces = false;

  if (pkgContent) {
    try {
      const pkg = JSON.parse(pkgContent);
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      framework = detectNodeFramework(deps);
      buildCommand = pkg.scripts?.build ?? null;
      startCommand = pkg.scripts?.start ?? null;
      hasWorkspaces = Boolean(pkg.workspaces);
    } catch {
      // malformed package.json
    }
  }

  const packageManager = detectNodePackageManager(files);
  const suggestedPort = detectNodePort(framework);

  return {
    result: {
      runtime: "node",
      framework,
      packageManager,
      buildCommand,
      startCommand,
      suggestedPort,
    },
    hasWorkspaces,
  };
}

async function detectPython(
  octokit: any,
  owner: string,
  repo: string,
  files: string[],
  rootDir: string,
): Promise<Omit<DetectionResult, "rootDirectory" | "isMonorepo" | "candidateDirectories">> {
  let framework: FrameworkType = null;
  let packageManager: PackageManagerType = "pip";
  let startCommand: string | null = null;

  const hasPoetry =
    files.includes("pyproject.toml") && !files.includes("requirements.txt");

  if (hasPoetry) {
    packageManager = "poetry";
    const pyproject = await fetchFileContent(
      octokit,
      owner,
      repo,
      joinRepoPath(rootDir, "pyproject.toml"),
    );
    if (pyproject) {
      const lower = pyproject.toLowerCase();
      if (lower.includes("fastapi")) framework = "fastapi";
      else if (lower.includes("django")) framework = "django";
      else if (lower.includes("flask")) framework = "flask";
    }
  } else {
    const req = await fetchFileContent(
      octokit,
      owner,
      repo,
      joinRepoPath(rootDir, "requirements.txt"),
    );
    if (req) {
      const lower = req.toLowerCase();
      if (lower.includes("fastapi")) framework = "fastapi";
      else if (lower.includes("django")) framework = "django";
      else if (lower.includes("flask")) framework = "flask";
    }
  }

  if (framework === "fastapi") {
    startCommand = "uvicorn main:app --host 0.0.0.0 --port 8000";
  } else if (framework === "django") {
    startCommand = "python manage.py runserver 0.0.0.0:8000";
  } else if (framework === "flask") {
    startCommand = "flask run --host=0.0.0.0 --port=8000";
  } else {
    startCommand = "python app.py";
  }

  return {
    runtime: "python",
    framework,
    packageManager,
    buildCommand: null,
    startCommand,
    suggestedPort: 8000,
  };
}

function detectJava(
  files: string[],
): Omit<DetectionResult, "rootDirectory" | "isMonorepo" | "candidateDirectories"> {
  const isMaven = files.includes("pom.xml");
  const packageManager: PackageManagerType = isMaven ? "maven" : "gradle";
  const buildCommand = isMaven ? "mvn clean package -DskipTests" : "gradle build";
  const startCommand = isMaven
    ? "java -jar target/*.jar"
    : "java -jar build/libs/*.jar";

  return {
    runtime: "java",
    framework: "spring-boot",
    packageManager,
    buildCommand,
    startCommand,
    suggestedPort: 8080,
  };
}

function detectGo(): Omit<
  DetectionResult,
  "rootDirectory" | "isMonorepo" | "candidateDirectories"
> {
  return {
    runtime: "go",
    framework: null,
    packageManager: null,
    buildCommand: "go build -o app .",
    startCommand: "./app",
    suggestedPort: 8080,
  };
}

async function detectPhp(
  octokit: any,
  owner: string,
  repo: string,
  rootDir: string,
): Promise<Omit<DetectionResult, "rootDirectory" | "isMonorepo" | "candidateDirectories">> {
  let framework: FrameworkType = null;

  const composerContent = await fetchFileContent(
    octokit,
    owner,
    repo,
    joinRepoPath(rootDir, "composer.json"),
  );
  if (composerContent) {
    try {
      const composer = JSON.parse(composerContent);
      const req = composer.require || {};
      if ("laravel/framework" in req) framework = "laravel";
    } catch {
      // malformed composer.json
    }
  }

  return {
    runtime: "php",
    framework,
    packageManager: null,
    buildCommand: null,
    startCommand:
      framework === "laravel"
        ? "php artisan serve --host=0.0.0.0 --port=8000"
        : "php -S 0.0.0.0:8000",
    suggestedPort: 8000,
  };
}

async function findCandidateDirectories(
  octokit: any,
  owner: string,
  repo: string,
): Promise<string[]> {
  const dirs = new Set<string>();

  // 1. Prefer recursive git tree for fast single-request scan
  if (octokit.rest?.git?.getTree) {
    try {
      const { data } = await octokit.rest.git.getTree({
        owner,
        repo,
        tree_sha: "HEAD",
        recursive: "true",
      });
      if (Array.isArray(data?.tree)) {
        for (const entry of data.tree) {
          if (entry.type !== "blob" || typeof entry.path !== "string") continue;
          const parts = entry.path.split("/");
          if (parts.length < 2) continue;
          const fileName = parts[parts.length - 1];
          if (!MANIFEST_FILES.has(fileName)) continue;
          if (parts.some((p: string) => IGNORED_DIRS.has(p))) continue;
          dirs.add(parts.slice(0, -1).join("/"));
        }
        return Array.from(dirs).sort();
      }
    } catch {
      // Fall back to checking common monorepo folders
    }
  }

  // 2. Fallback: inspect apps/, packages/, services/
  for (const parent of ["apps", "packages", "services"]) {
    try {
      const { data } = await octokit.rest.repos.getContent({
        owner,
        repo,
        path: parent,
      });
      if (!Array.isArray(data)) continue;
      for (const item of data) {
        if (item.type !== "dir") continue;
        const subPath = `${parent}/${item.name}`;
        try {
          const { data: subData } = await octokit.rest.repos.getContent({
            owner,
            repo,
            path: subPath,
          });
          if (
            Array.isArray(subData) &&
            subData.some((f: any) => f.type === "file" && MANIFEST_FILES.has(f.name))
          ) {
            dirs.add(subPath);
          }
        } catch {
          // ignore unreadable subdirectory
        }
      }
    } catch {
      // parent folder does not exist
    }
  }

  return Array.from(dirs).sort();
}

export async function detectRepository(
  installationId: string,
  owner: string,
  repo: string,
  rawRootDirectory = ".",
): Promise<DetectionResult> {
  const octokit = await getInstallationClient(Number(installationId));
  const rootDir = normalizeRootDirectory(rawRootDirectory);
  const contentPath = rootDir === "." ? "" : rootDir;

  let dirFiles: string[] = [];
  try {
    const { data } = await octokit.rest.repos.getContent({
      owner,
      repo,
      path: contentPath,
    });
    if (Array.isArray(data)) {
      dirFiles = (data as RepoContentItem[])
        .filter((f) => f.type === "file")
        .map((f) => f.name);
    }
  } catch (err: any) {
    logger.warn("Failed to list repo directory contents", {
      owner,
      repo,
      rootDir,
      error: err.message,
    });
    return {
      runtime: "custom",
      framework: null,
      packageManager: null,
      buildCommand: null,
      startCommand: null,
      suggestedPort: 3000,
      rootDirectory: rootDir,
      isMonorepo: false,
      candidateDirectories: [],
    };
  }

  logger.info("Detected directory files for detection", {
    owner,
    repo,
    rootDir,
    files: dirFiles,
  });

  let hasWorkspaces = false;
  let baseResult: Omit<
    DetectionResult,
    "rootDirectory" | "isMonorepo" | "candidateDirectories"
  >;

  if (dirFiles.includes("package.json")) {
    const nodeRes = await detectNode(octokit, owner, repo, dirFiles, rootDir);
    baseResult = nodeRes.result;
    hasWorkspaces = nodeRes.hasWorkspaces;
  } else if (
    dirFiles.includes("requirements.txt") ||
    dirFiles.includes("pyproject.toml")
  ) {
    baseResult = await detectPython(octokit, owner, repo, dirFiles, rootDir);
  } else if (
    dirFiles.includes("pom.xml") ||
    dirFiles.includes("build.gradle")
  ) {
    baseResult = detectJava(dirFiles);
  } else if (dirFiles.includes("go.mod")) {
    baseResult = detectGo();
  } else if (dirFiles.includes("composer.json")) {
    baseResult = await detectPhp(octokit, owner, repo, rootDir);
  } else {
    baseResult = {
      runtime: "custom",
      framework: null,
      packageManager: null,
      buildCommand: null,
      startCommand: null,
      suggestedPort: 3000,
    };
  }

  let isMonorepo = false;
  let candidateDirectories: string[] = [];

  if (rootDir === ".") {
    const hasMarker =
      hasWorkspaces || dirFiles.some((f) => MONOREPO_MARKERS.has(f));
    candidateDirectories = await findCandidateDirectories(octokit, owner, repo);
    isMonorepo = hasMarker || candidateDirectories.length > 0;
  }

  return {
    ...baseResult,
    rootDirectory: rootDir,
    isMonorepo,
    candidateDirectories,
  };
}
