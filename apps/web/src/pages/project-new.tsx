import { useEffect, useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Loader2,
  Sparkles,
  Container,
  Boxes,
  GitBranch,
  AlertCircle,
  FolderTree,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  githubApi,
  projectsApi,
  type RuntimeType,
  type DeploymentTarget,
} from "@/lib/api";

const RUNTIME_LABELS: Record<RuntimeType, string> = {
  node: "Node.js",
  python: "Python",
  java: "Java",
  go: "Go",
  php: "PHP",
  custom: "Custom",
};

const RUNTIME_BADGE_COLORS: Record<RuntimeType, string> = {
  node: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  python: "border-sky-500/30 bg-sky-500/10 text-sky-400",
  java: "border-orange-500/30 bg-orange-500/10 text-orange-400",
  go: "border-cyan-500/30 bg-cyan-500/10 text-cyan-400",
  php: "border-indigo-500/30 bg-indigo-500/10 text-indigo-400",
  custom: "border-zinc-500/30 bg-zinc-500/10 text-zinc-300",
};

export function NewProjectPage() {
  const [searchParams] = useSearchParams();
  const repoId = searchParams.get("repoId") || "";
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [name, setName] = useState("");
  const [rootDirectory, setRootDirectory] = useState(".");
  const [activeDetectDir, setActiveDetectDir] = useState(".");
  const [isMonorepo, setIsMonorepo] = useState(false);
  const [candidateDirs, setCandidateDirs] = useState<string[]>([]);
  const [runtime, setRuntime] = useState<RuntimeType>("node");
  const [framework, setFramework] = useState("");
  const [packageManager, setPackageManager] = useState("");
  const [buildCommand, setBuildCommand] = useState("");
  const [startCommand, setStartCommand] = useState("");
  const [port, setPort] = useState<number>(3000);
  const [deploymentTarget, setDeploymentTarget] =
    useState<DeploymentTarget>("docker");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: selectedRepos = [] } = useQuery({
    queryKey: ["selectedRepositories"],
    queryFn: () => githubApi.getSelectedRepositories(),
  });

  const selectedRepo = selectedRepos.find((r) => r.id === repoId);

  const {
    data: detection,
    isLoading: isDetecting,
    isFetching: isRefetching,
    error: detectError,
    refetch,
  } = useQuery({
    queryKey: ["projectDetect", repoId, activeDetectDir],
    queryFn: () => projectsApi.detect(repoId, activeDetectDir),
    enabled: Boolean(repoId),
    retry: false,
  });

  useEffect(() => {
    if (selectedRepo && !name) {
      setName(selectedRepo.name);
    }
  }, [selectedRepo, name]);

  useEffect(() => {
    if (detection) {
      setRuntime(detection.runtime);
      setFramework(detection.framework || "");
      setPackageManager(detection.packageManager || "");
      setBuildCommand(detection.buildCommand || "");
      setStartCommand(detection.startCommand || "");
      setPort(detection.suggestedPort || 3000);
      if (detection.isMonorepo) {
        setIsMonorepo(true);
      }
      if (detection.candidateDirectories?.length > 0) {
        setCandidateDirs(detection.candidateDirectories);
      }
    }
  }, [detection]);

  const handleSelectCandidateDir = (dir: string) => {
    setRootDirectory(dir);
    setActiveDetectDir(dir);
  };

  const handleRedetect = () => {
    const target = rootDirectory.trim() || ".";
    setRootDirectory(target);
    if (target === activeDetectDir) {
      refetch();
    } else {
      setActiveDetectDir(target);
    }
  };

  const createMutation = useMutation({
    mutationFn: () =>
      projectsApi.create({
        repositoryId: repoId,
        name: name.trim(),
        runtime,
        framework: framework.trim() || null,
        packageManager: packageManager.trim() || null,
        buildCommand: buildCommand.trim() || null,
        startCommand: startCommand.trim() || null,
        port: Number(port) || 3000,
        deploymentTarget,
        rootDirectory: rootDirectory.trim() || ".",
      }),
    onSuccess: (project) => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      navigate(`/projects/${project.id}`);
    },
    onError: (err: unknown) => {
      const msg =
        err instanceof Error ? err.message : "Failed to create project";
      setErrorMsg(msg);
    },
  });

  if (!repoId) {
    return (
      <div className="space-y-4">
        <Card className="border-[#27272a] bg-[#111113]">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <AlertCircle className="h-6 w-6 text-red-400" />
            <p className="mt-3 text-sm text-[#fafafa]">
              No repository selected
            </p>
            <p className="mt-1 text-xs text-[#71717a]">
              Select an imported repository from the Projects page first.
            </p>
            <Button
              size="sm"
              asChild
              className="mt-4 bg-[#fafafa] text-[#09090b] hover:bg-[#fafafa]/90"
            >
              <Link to="/projects">Go to Projects</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center gap-3">
        <Button
          variant="outline"
          size="sm"
          asChild
          className="h-8 border-[#27272a] text-[#a1a1aa] hover:text-[#fafafa]"
        >
          <Link to="/projects">
            <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
            Back
          </Link>
        </Button>
        <div>
          <h1 className="text-lg font-semibold text-[#fafafa]">
            Configure Project
          </h1>
          <p className="text-xs text-[#a1a1aa]">
            {selectedRepo ? (
              <span className="inline-flex items-center gap-1.5">
                <span>{selectedRepo.fullName}</span>
                <span>•</span>
                <span className="inline-flex items-center gap-1">
                  <GitBranch className="h-3 w-3" />
                  {selectedRepo.defaultBranch}
                </span>
              </span>
            ) : (
              "Inspect repository and configure build & runtime settings"
            )}
          </p>
        </div>
      </div>

      {isDetecting ? (
        <Card className="border-[#27272a] bg-[#111113]">
          <CardContent className="flex flex-col items-center justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-[#fafafa]" />
            <p className="mt-4 text-sm font-medium text-[#fafafa]">
              Inspecting repository...
            </p>
            <p className="mt-1 text-xs text-[#71717a]">
              Scanning root files to detect runtime, framework, and commands.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-[#27272a] bg-[#111113]">
          <CardHeader className="pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm font-medium text-[#fafafa]">
                  Build & Runtime Configuration
                </CardTitle>
                <CardDescription className="text-xs text-[#a1a1aa]">
                  Auto-detected settings can be customized before creating the
                  project.
                </CardDescription>
              </div>
              {detection && (
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${RUNTIME_BADGE_COLORS[detection.runtime]}`}
                  >
                    <Sparkles className="h-3 w-3" />
                    {RUNTIME_LABELS[detection.runtime]}
                    {detection.framework ? ` • ${detection.framework}` : ""}
                  </span>
                </div>
              )}
            </div>
          </CardHeader>

          <CardContent>
            {detectError && (
              <div className="mb-4 rounded-md border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                Could not auto-detect repository settings:{" "}
                {detectError instanceof Error
                  ? detectError.message
                  : "Unknown error"}
                . You can configure manually below.
              </div>
            )}

            {errorMsg && (
              <div className="mb-4 rounded-md border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-400">
                {errorMsg}
              </div>
            )}

            {(isMonorepo || candidateDirs.length > 0) && (
              <div className="mb-4 rounded-md border border-[#27272a] bg-[#09090b] p-3">
                <div className="flex items-center gap-2 text-xs font-medium text-[#fafafa]">
                  <FolderTree className="h-3.5 w-3.5 text-[#a1a1aa]" />
                  Monorepo detected — select a root directory
                </div>
                <p className="mt-1 text-[11px] text-[#71717a]">
                  Click a detected package directory to re-run framework detection for that app.
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSelectCandidateDir(".")}
                    className={`rounded border px-2 py-1 font-mono text-[11px] transition-colors ${
                      activeDetectDir === "."
                        ? "border-[#fafafa]/40 bg-[#27272a] text-[#fafafa]"
                        : "border-[#27272a] bg-[#111113] text-[#a1a1aa] hover:text-[#fafafa]"
                    }`}
                  >
                    .
                  </button>
                  {candidateDirs.map((dir) => (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => handleSelectCandidateDir(dir)}
                      className={`rounded border px-2 py-1 font-mono text-[11px] transition-colors ${
                        activeDetectDir === dir
                          ? "border-[#fafafa]/40 bg-[#27272a] text-[#fafafa]"
                          : "border-[#27272a] bg-[#111113] text-[#a1a1aa] hover:text-[#fafafa]"
                      }`}
                    >
                      {dir}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setErrorMsg(null);
                createMutation.mutate();
              }}
              className="space-y-4"
            >
              <div className="space-y-1.5">
                <Label htmlFor="rootDirectory" className="text-xs text-[#a1a1aa]">
                  Root Directory
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="rootDirectory"
                    value={rootDirectory}
                    onChange={(e) => setRootDirectory(e.target.value)}
                    placeholder="."
                    className="border-[#27272a] bg-[#09090b] font-mono text-xs text-[#fafafa]"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleRedetect}
                    disabled={isRefetching}
                    className="shrink-0 border-[#27272a] text-xs text-[#a1a1aa] hover:text-[#fafafa]"
                  >
                    {isRefetching ? (
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                    )}
                    Re-detect
                  </Button>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="name" className="text-xs text-[#a1a1aa]">
                    Project Name
                  </Label>
                  <Input
                    id="name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="my-awesome-app"
                    className="border-[#27272a] bg-[#09090b] text-xs text-[#fafafa]"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="runtime" className="text-xs text-[#a1a1aa]">
                    Runtime
                  </Label>
                  <select
                    id="runtime"
                    value={runtime}
                    onChange={(e) => setRuntime(e.target.value as RuntimeType)}
                    className="flex h-9 w-full rounded-md border border-[#27272a] bg-[#09090b] px-3 py-1 text-xs text-[#fafafa] focus:outline-none focus:ring-1 focus:ring-[#fafafa]/20"
                  >
                    <option value="node">Node.js</option>
                    <option value="python">Python</option>
                    <option value="java">Java</option>
                    <option value="go">Go</option>
                    <option value="php">PHP</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="framework" className="text-xs text-[#a1a1aa]">
                    Framework
                  </Label>
                  <Input
                    id="framework"
                    value={framework}
                    onChange={(e) => setFramework(e.target.value)}
                    placeholder="e.g. nextjs, fastapi"
                    className="border-[#27272a] bg-[#09090b] text-xs text-[#fafafa]"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="packageManager"
                    className="text-xs text-[#a1a1aa]"
                  >
                    Package Manager
                  </Label>
                  <Input
                    id="packageManager"
                    value={packageManager}
                    onChange={(e) => setPackageManager(e.target.value)}
                    placeholder="e.g. pnpm, pip"
                    className="border-[#27272a] bg-[#09090b] text-xs text-[#fafafa]"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="port" className="text-xs text-[#a1a1aa]">
                    Port
                  </Label>
                  <Input
                    id="port"
                    type="number"
                    min={1}
                    max={65535}
                    required
                    value={port}
                    onChange={(e) => setPort(Number(e.target.value))}
                    className="border-[#27272a] bg-[#09090b] text-xs text-[#fafafa]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="buildCommand"
                  className="text-xs text-[#a1a1aa]"
                >
                  Build Command
                </Label>
                <Input
                  id="buildCommand"
                  value={buildCommand}
                  onChange={(e) => setBuildCommand(e.target.value)}
                  placeholder="e.g. npm run build"
                  className="border-[#27272a] bg-[#09090b] font-mono text-xs text-[#fafafa]"
                />
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="startCommand"
                  className="text-xs text-[#a1a1aa]"
                >
                  Start Command
                </Label>
                <Input
                  id="startCommand"
                  value={startCommand}
                  onChange={(e) => setStartCommand(e.target.value)}
                  placeholder="e.g. npm start"
                  className="border-[#27272a] bg-[#09090b] font-mono text-xs text-[#fafafa]"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-[#a1a1aa]">
                  Deployment Target
                </Label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setDeploymentTarget("docker")}
                    className={`flex items-center gap-2.5 rounded-md border px-3 py-2.5 text-left text-xs transition-colors ${
                      deploymentTarget === "docker"
                        ? "border-[#fafafa]/40 bg-[#27272a]/50 text-[#fafafa]"
                        : "border-[#27272a] bg-[#09090b] text-[#a1a1aa] hover:border-[#27272a]/80 hover:text-[#fafafa]"
                    }`}
                  >
                    <Container className="h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-medium">Docker</p>
                      <p className="text-[10px] text-[#71717a]">
                        Single container deployment
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeploymentTarget("kubernetes")}
                    className={`flex items-center gap-2.5 rounded-md border px-3 py-2.5 text-left text-xs transition-colors ${
                      deploymentTarget === "kubernetes"
                        ? "border-[#fafafa]/40 bg-[#27272a]/50 text-[#fafafa]"
                        : "border-[#27272a] bg-[#09090b] text-[#a1a1aa] hover:border-[#27272a]/80 hover:text-[#fafafa]"
                    }`}
                  >
                    <Boxes className="h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-medium">Kubernetes</p>
                      <p className="text-[10px] text-[#71717a]">
                        Cluster workload &amp; service
                      </p>
                    </div>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#27272a] pt-4">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => navigate("/projects")}
                  className="border-[#27272a] text-xs text-[#a1a1aa]"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={createMutation.isPending || !name.trim()}
                  className="bg-[#fafafa] text-xs text-[#09090b] hover:bg-[#fafafa]/90"
                >
                  {createMutation.isPending ? (
                    <>
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      Creating...
                    </>
                  ) : (
                    "Create Project"
                  )}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
