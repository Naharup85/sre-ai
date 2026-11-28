import { useEffect, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Loader2,
  ExternalLink,
  GitBranch,
  Container,
  Boxes,
  Trash2,
  Save,
  CheckCircle2,
  Plus,
  Lock,
  KeyRound,
  Rocket,
  Terminal,
  Clock,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  RefreshCw,
  Sparkles,
  Wrench,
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
  projectsApi,
  deploymentsApi,
  type RuntimeType,
  type DeploymentTarget,
  type DeploymentStatus,
  type DeploymentTrigger,
} from "@/lib/api";

const RUNTIME_LABELS: Record<RuntimeType, string> = {
  node: "Node.js",
  python: "Python",
  java: "Java",
  go: "Go",
  php: "PHP",
  custom: "Custom",
};

const IN_PROGRESS_STATUSES = new Set<DeploymentStatus>([
  "queued",
  "cloning",
  "building",
  "deploying",
]);

const DEPLOY_STATUS_STYLES: Record<
  DeploymentStatus,
  { label: string; className: string }
> = {
  queued: {
    label: "Queued",
    className: "border-zinc-500/30 bg-zinc-500/10 text-zinc-300",
  },
  cloning: {
    label: "Cloning",
    className: "border-sky-500/30 bg-sky-500/10 text-sky-400",
  },
  building: {
    label: "Building",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  },
  deploying: {
    label: "Deploying",
    className: "border-indigo-500/30 bg-indigo-500/10 text-indigo-400",
  },
  running: {
    label: "Running",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  },
  failed: {
    label: "Failed",
    className: "border-red-500/30 bg-red-500/10 text-red-400",
  },
};

const TRIGGER_LABELS: Record<DeploymentTrigger, string> = {
  manual: "Manual",
  webhook: "Git Push",
  rollback: "Rollback",
};

export function ProjectDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: project, isLoading, error } = useQuery({
    queryKey: ["project", id],
    queryFn: () => projectsApi.get(id),
    enabled: Boolean(id),
  });

  const { data: envVarsData = [] } = useQuery({
    queryKey: ["projectEnv", id],
    queryFn: () => projectsApi.getEnv(id),
    enabled: Boolean(id),
  });

  const { data: deployments = [] } = useQuery({
    queryKey: ["deployments", id],
    queryFn: () => deploymentsApi.listByProject(id),
    enabled: Boolean(id),
    refetchInterval: (query) => {
      const list = query.state.data || [];
      return list.some((d) => IN_PROGRESS_STATUSES.has(d.status)) ? 2000 : false;
    },
  });

  const [selectedDeploymentId, setSelectedDeploymentId] = useState<string | null>(
    null,
  );
  const [deployErrorMsg, setDeployErrorMsg] = useState<string | null>(null);

  const activeDeploymentId =
    selectedDeploymentId || (deployments.length > 0 ? deployments[0].id : null);

  const { data: activeDeployment } = useQuery({
    queryKey: ["deployment", activeDeploymentId],
    queryFn: () => deploymentsApi.get(activeDeploymentId!),
    enabled: Boolean(activeDeploymentId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status && IN_PROGRESS_STATUSES.has(status) ? 2000 : false;
    },
  });

  const [name, setName] = useState("");
  const [rootDirectory, setRootDirectory] = useState(".");
  const [runtime, setRuntime] = useState<RuntimeType>("node");
  const [framework, setFramework] = useState("");
  const [packageManager, setPackageManager] = useState("");
  const [buildCommand, setBuildCommand] = useState("");
  const [startCommand, setStartCommand] = useState("");
  const [port, setPort] = useState<number>(3000);
  const [deploymentTarget, setDeploymentTarget] =
    useState<DeploymentTarget>("docker");
  const [autoDeploy, setAutoDeploy] = useState(true);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [envRows, setEnvRows] = useState<
    Array<{ key: string; value: string; isSecret: boolean }>
  >([]);
  const [envSavedNotice, setEnvSavedNotice] = useState(false);
  const [envErrorMsg, setEnvErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (project) {
      setName(project.name);
      setRootDirectory(project.rootDirectory || ".");
      setRuntime(project.runtime);
      setFramework(project.framework || "");
      setPackageManager(project.packageManager || "");
      setBuildCommand(project.buildCommand || "");
      setStartCommand(project.startCommand || "");
      setPort(project.port);
      setDeploymentTarget(project.deploymentTarget);
      setAutoDeploy(project.autoDeploy ?? true);
    }
  }, [project]);

  useEffect(() => {
    setEnvRows(
      envVarsData.map((v) => ({
        key: v.key,
        value: v.value,
        isSecret: v.isSecret,
      })),
    );
  }, [envVarsData]);

  const updateMutation = useMutation({
    mutationFn: () =>
      projectsApi.update(id, {
        name: name.trim(),
        rootDirectory: rootDirectory.trim() || ".",
        runtime,
        framework: framework.trim() || null,
        packageManager: packageManager.trim() || null,
        buildCommand: buildCommand.trim() || null,
        startCommand: startCommand.trim() || null,
        port: Number(port) || 3000,
        deploymentTarget,
        autoDeploy,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["project", id] });
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      setErrorMsg(null);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    },
    onError: (err: unknown) => {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to update project",
      );
    },
  });

  const envMutation = useMutation({
    mutationFn: () =>
      projectsApi.upsertEnv(
        id,
        envRows
          .filter((r) => r.key.trim() !== "")
          .map((r) => ({
            key: r.key.trim(),
            value: r.value,
            isSecret: r.isSecret,
          })),
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projectEnv", id] });
      setEnvErrorMsg(null);
      setEnvSavedNotice(true);
      setTimeout(() => setEnvSavedNotice(false), 3000);
    },
    onError: (err: unknown) => {
      setEnvErrorMsg(
        err instanceof Error
          ? err.message
          : "Failed to save environment variables",
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => projectsApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      navigate("/projects", { replace: true });
    },
    onError: (err: unknown) => {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to delete project",
      );
    },
  });

  const deployMutation = useMutation({
    mutationFn: () => deploymentsApi.trigger(id),
    onSuccess: (deployment) => {
      setDeployErrorMsg(null);
      setSelectedDeploymentId(deployment.id);
      queryClient.invalidateQueries({ queryKey: ["deployments", id] });
    },
    onError: (err: unknown) => {
      setDeployErrorMsg(
        err instanceof Error ? err.message : "Failed to trigger deployment",
      );
    },
  });

  const redeployMutation = useMutation({
    mutationFn: (deploymentId: string) => deploymentsApi.redeploy(deploymentId),
    onSuccess: (deployment) => {
      setDeployErrorMsg(null);
      setSelectedDeploymentId(deployment.id);
      queryClient.invalidateQueries({ queryKey: ["deployments", id] });
    },
    onError: (err: unknown) => {
      setDeployErrorMsg(
        err instanceof Error ? err.message : "Failed to redeploy",
      );
    },
  });

  const rollbackMutation = useMutation({
    mutationFn: (deploymentId: string) => deploymentsApi.rollback(deploymentId),
    onSuccess: (deployment) => {
      setDeployErrorMsg(null);
      setSelectedDeploymentId(deployment.id);
      queryClient.invalidateQueries({ queryKey: ["deployments", id] });
    },
    onError: (err: unknown) => {
      setDeployErrorMsg(
        err instanceof Error ? err.message : "Failed to rollback",
      );
    },
  });

  const analyzeMutation = useMutation({
    mutationFn: (deploymentId: string) => deploymentsApi.analyze(deploymentId),
    onSuccess: (updated) => {
      setDeployErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ["deployment", updated.id] });
      queryClient.invalidateQueries({ queryKey: ["deployments", id] });
    },
    onError: (err: unknown) => {
      setDeployErrorMsg(
        err instanceof Error ? err.message : "AI analysis failed",
      );
    },
  });

  const applyFixAndRedeployMutation = useMutation({
    mutationFn: async ({
      deploymentId,
      patch,
    }: {
      deploymentId: string;
      patch: {
        buildCommand?: string;
        startCommand?: string;
        port?: number;
        rootDirectory?: string;
      };
    }) => {
      await projectsApi.update(id, patch);
      return deploymentsApi.redeploy(deploymentId);
    },
    onSuccess: (newDep) => {
      setDeployErrorMsg(null);
      setSelectedDeploymentId(newDep.id);
      queryClient.invalidateQueries({ queryKey: ["project", id] });
      queryClient.invalidateQueries({ queryKey: ["deployments", id] });
    },
    onError: (err: unknown) => {
      setDeployErrorMsg(
        err instanceof Error
          ? err.message
          : "Failed to apply fix and redeploy",
      );
    },
  });

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center text-xs text-[#a1a1aa]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Loading project configuration...
      </div>
    );
  }

  if (error || !project) {
    return (
      <Card className="border-[#27272a] bg-[#111113]">
        <CardContent className="flex flex-col items-center justify-center py-12">
          <p className="text-sm text-[#fafafa]">Project not found</p>
          <Button
            size="sm"
            asChild
            className="mt-4 bg-[#fafafa] text-[#09090b] hover:bg-[#fafafa]/90"
          >
            <Link to="/projects">Back to Projects</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            asChild
            className="h-8 border-[#27272a] text-[#a1a1aa] hover:text-[#fafafa]"
          >
            <Link to="/projects">
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              Projects
            </Link>
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-semibold text-[#fafafa]">
                {project.name}
              </h1>
              <span className="rounded border border-[#27272a] bg-[#111113] px-2 py-0.5 text-[10px] font-medium text-[#a1a1aa]">
                {RUNTIME_LABELS[project.runtime]}
              </span>
              <span className="inline-flex items-center gap-1 rounded border border-[#27272a] bg-[#111113] px-2 py-0.5 text-[10px] font-medium text-[#a1a1aa]">
                {project.deploymentTarget === "kubernetes" ? (
                  <Boxes className="h-3 w-3" />
                ) : (
                  <Container className="h-3 w-3" />
                )}
                {project.deploymentTarget === "kubernetes"
                  ? "Kubernetes"
                  : "Docker"}
              </span>
            </div>
            {project.repository && (
              <div className="mt-0.5 flex items-center gap-2 text-xs text-[#71717a]">
                <span>{project.repository.fullName}</span>
                <span>•</span>
                <span className="inline-flex items-center gap-1">
                  <GitBranch className="h-3 w-3" />
                  {project.repository.defaultBranch}
                </span>
                <a
                  href={project.repository.htmlUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#a1a1aa] hover:text-[#fafafa]"
                >
                  GitHub <ExternalLink className="h-2.5 w-2.5" />
                </a>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            disabled={deployMutation.isPending}
            title="Deploy latest commit"
            onClick={() => deployMutation.mutate()}
            className="h-8 gap-1.5 bg-[#fafafa] text-xs text-[#09090b] hover:bg-[#fafafa]/90 disabled:opacity-50"
          >
            {deployMutation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Rocket className="h-3.5 w-3.5" />
            )}
            Deploy
          </Button>

          <Button
            variant="outline"
            size="sm"
            disabled={deleteMutation.isPending}
            onClick={() => deleteMutation.mutate()}
            className="h-8 border-red-500/30 text-xs text-red-400 hover:bg-red-500/10 hover:text-red-300"
          >
            {deleteMutation.isPending ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
            )}
            Delete
          </Button>
        </div>
      </div>

      {deployErrorMsg && (
        <div className="rounded-md border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-400">
          {deployErrorMsg}
        </div>
      )}

      {/* Edit Form */}
      <Card className="border-[#27272a] bg-[#111113]">
        <CardHeader className="pb-4">
          <CardTitle className="text-sm font-medium text-[#fafafa]">
            Project Configuration
          </CardTitle>
          <CardDescription className="text-xs text-[#a1a1aa]">
            Update runtime, build/start commands, port, or deployment target.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {errorMsg && (
            <div className="mb-4 rounded-md border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-400">
              {errorMsg}
            </div>
          )}

          {savedNotice && (
            <div className="mb-4 flex items-center gap-2 rounded-md border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Configuration saved.
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateMutation.mutate();
            }}
            className="space-y-4"
          >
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
              <Label htmlFor="rootDirectory" className="text-xs text-[#a1a1aa]">
                Root Directory
              </Label>
              <Input
                id="rootDirectory"
                value={rootDirectory}
                onChange={(e) => setRootDirectory(e.target.value)}
                placeholder="."
                className="border-[#27272a] bg-[#09090b] font-mono text-xs text-[#fafafa]"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="buildCommand" className="text-xs text-[#a1a1aa]">
                Build Command
              </Label>
              <Input
                id="buildCommand"
                value={buildCommand}
                onChange={(e) => setBuildCommand(e.target.value)}
                className="border-[#27272a] bg-[#09090b] font-mono text-xs text-[#fafafa]"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="startCommand" className="text-xs text-[#a1a1aa]">
                Start Command
              </Label>
              <Input
                id="startCommand"
                value={startCommand}
                onChange={(e) => setStartCommand(e.target.value)}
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
                      : "border-[#27272a] bg-[#09090b] text-[#a1a1aa] hover:text-[#fafafa]"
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
                      : "border-[#27272a] bg-[#09090b] text-[#a1a1aa] hover:text-[#fafafa]"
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

            <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#27272a] bg-[#09090b] px-3 py-2.5">
              <div>
                <p className="text-xs font-medium text-[#fafafa]">
                  Auto-Deploy on Push
                </p>
                <p className="text-[11px] text-[#71717a]">
                  Automatically trigger a deployment when commits are pushed to
                  the default branch.
                </p>
              </div>
              <input
                type="checkbox"
                checked={autoDeploy}
                onChange={(e) => setAutoDeploy(e.target.checked)}
                className="h-4 w-4 rounded border-[#27272a] bg-[#111113]"
              />
            </label>

            <div className="flex justify-end border-t border-[#27272a] pt-4">
              <Button
                type="submit"
                size="sm"
                disabled={updateMutation.isPending || !name.trim()}
                className="bg-[#fafafa] text-xs text-[#09090b] hover:bg-[#fafafa]/90"
              >
                {updateMutation.isPending ? (
                  <>
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <Save className="mr-1.5 h-3.5 w-3.5" />
                    Save Changes
                  </>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Environment Variables Editor */}
      <Card className="border-[#27272a] bg-[#111113]">
        <CardHeader className="pb-4">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-sm font-medium text-[#fafafa]">
                <KeyRound className="h-4 w-4 text-[#a1a1aa]" />
                Environment Variables
              </CardTitle>
              <CardDescription className="text-xs text-[#a1a1aa]">
                Encrypted at rest with AES-256-GCM. Secret values are masked
                after saving.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setEnvRows((prev) => [
                  ...prev,
                  { key: "", value: "", isSecret: true },
                ])
              }
              className="h-7 gap-1 border-[#27272a] text-xs text-[#fafafa]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Row
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {envErrorMsg && (
            <div className="rounded-md border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-400">
              {envErrorMsg}
            </div>
          )}

          {envSavedNotice && (
            <div className="flex items-center gap-2 rounded-md border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Environment variables saved.
            </div>
          )}

          {envRows.length === 0 ? (
            <div className="rounded-md border border-[#27272a] bg-[#09090b] py-8 text-center text-xs text-[#71717a]">
              No environment variables configured. Click &ldquo;Add Row&rdquo;
              to add one.
            </div>
          ) : (
            <div className="space-y-2">
              {envRows.map((row, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 items-center gap-2"
                >
                  <Input
                    value={row.key}
                    onChange={(e) =>
                      setEnvRows((prev) =>
                        prev.map((r, i) =>
                          i === idx
                            ? { ...r, key: e.target.value.toUpperCase() }
                            : r,
                        ),
                      )
                    }
                    placeholder="DATABASE_URL"
                    className="col-span-4 border-[#27272a] bg-[#09090b] font-mono text-xs text-[#fafafa]"
                  />
                  <Input
                    value={row.value}
                    type={row.isSecret && row.value !== "••••••••" ? "password" : "text"}
                    onChange={(e) =>
                      setEnvRows((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, value: e.target.value } : r,
                        ),
                      )
                    }
                    placeholder="value"
                    className="col-span-5 border-[#27272a] bg-[#09090b] font-mono text-xs text-[#fafafa]"
                  />
                  <label className="col-span-2 flex cursor-pointer items-center justify-center gap-1.5 text-[11px] text-[#a1a1aa]">
                    <input
                      type="checkbox"
                      checked={row.isSecret}
                      onChange={(e) =>
                        setEnvRows((prev) =>
                          prev.map((r, i) =>
                            i === idx
                              ? { ...r, isSecret: e.target.checked }
                              : r,
                          ),
                        )
                      }
                      className="rounded border-[#27272a] bg-[#09090b]"
                    />
                    <Lock className="h-3 w-3" />
                    Secret
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setEnvRows((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="col-span-1 h-8 w-8 p-0 text-[#71717a] hover:bg-red-500/10 hover:text-red-400"
                    title="Remove row"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end border-t border-[#27272a] pt-4">
            <Button
              type="button"
              size="sm"
              disabled={envMutation.isPending}
              onClick={() => envMutation.mutate()}
              className="bg-[#fafafa] text-xs text-[#09090b] hover:bg-[#fafafa]/90"
            >
              {envMutation.isPending ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Save className="mr-1.5 h-3.5 w-3.5" />
                  Save Environment Variables
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Deployments & Live Logs */}
      <Card className="border-[#27272a] bg-[#111113]">
        <CardHeader className="pb-4">
          <CardTitle className="flex items-center gap-2 text-sm font-medium text-[#fafafa]">
            <Terminal className="h-4 w-4 text-[#a1a1aa]" />
            Deployments ({deployments.length})
          </CardTitle>
          <CardDescription className="text-xs text-[#a1a1aa]">
            Build and container deployment history with live logs.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {deployments.length === 0 ? (
            <div className="rounded-md border border-[#27272a] bg-[#09090b] py-8 text-center text-xs text-[#71717a]">
              No deployments yet. Click &ldquo;Deploy&rdquo; above to build and
              run your application.
            </div>
          ) : (
            <div className="space-y-2">
              {deployments.map((dep) => {
                const statusStyle =
                  DEPLOY_STATUS_STYLES[dep.status] ||
                  DEPLOY_STATUS_STYLES.queued;
                const isSelected = activeDeploymentId === dep.id;
                const liveUrl =
                  dep.status === "running" && dep.deploymentUrl
                    ? dep.deploymentUrl
                    : null;

                return (
                  <div
                    key={dep.id}
                    className="rounded-md border border-[#27272a] bg-[#09090b]"
                  >
                    <div
                      onClick={() =>
                        setSelectedDeploymentId(isSelected ? null : dep.id)
                      }
                      className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2.5 hover:bg-[#111113]"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${statusStyle.className}`}
                        >
                          {IN_PROGRESS_STATUSES.has(dep.status) ? (
                            <Loader2 className="h-2.5 w-2.5 animate-spin" />
                          ) : dep.status === "failed" ? (
                            <AlertCircle className="h-2.5 w-2.5" />
                          ) : (
                            <Clock className="h-2.5 w-2.5" />
                          )}
                          {statusStyle.label}
                        </span>
                        <span className="rounded border border-[#27272a] bg-[#111113] px-1.5 py-0.5 text-[10px] text-[#a1a1aa]">
                          {TRIGGER_LABELS[dep.trigger] || "Manual"}
                        </span>
                        <span className="font-mono text-xs text-[#fafafa]">
                          {dep.commitSha ? dep.commitSha.slice(0, 7) : "HEAD"}
                        </span>
                        {dep.commitMessage && (
                          <span className="max-w-xs truncate text-xs text-[#a1a1aa]">
                            {dep.commitMessage}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-[11px] text-[#71717a]">
                        {liveUrl && (
                          <a
                            href={liveUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-emerald-400 hover:underline"
                          >
                            {liveUrl}
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={redeployMutation.isPending}
                          onClick={(e) => {
                            e.stopPropagation();
                            redeployMutation.mutate(dep.id);
                          }}
                          className="h-6 gap-1 border-[#27272a] px-2 text-[10px] text-[#a1a1aa] hover:text-[#fafafa]"
                          title="Rebuild and redeploy this commit"
                        >
                          <RefreshCw className="h-2.5 w-2.5" />
                          Redeploy
                        </Button>
                        {dep.status === "running" && dep.imageTag && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={rollbackMutation.isPending}
                            onClick={(e) => {
                              e.stopPropagation();
                              rollbackMutation.mutate(dep.id);
                            }}
                            className="h-6 gap-1 border-[#27272a] px-2 text-[10px] text-[#a1a1aa] hover:text-[#fafafa]"
                            title="Instant rollback to this built image"
                          >
                            <RotateCcw className="h-2.5 w-2.5" />
                            Rollback
                          </Button>
                        )}
                        <span>
                          {new Date(dep.createdAt).toLocaleString()}
                        </span>
                        {isSelected ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </div>
                    </div>

                    {isSelected && activeDeployment && (
                      <div className="space-y-3 border-t border-[#27272a] p-3">
                        {activeDeployment.errorMessage && (
                          <div className="rounded border border-red-500/20 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-400">
                            {activeDeployment.errorMessage}
                          </div>
                        )}

                        {activeDeployment.status === "failed" && (
                          <div className="rounded-md border border-[#27272a] bg-[#111113] p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-xs font-medium text-[#fafafa]">
                                <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                                AI Failure Diagnosis
                              </div>
                              {activeDeployment.aiAnalysis ? (
                                <div className="flex items-center gap-1.5">
                                  <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium uppercase text-amber-300">
                                    {activeDeployment.aiAnalysis.category.replace(
                                      "_",
                                      " ",
                                    )}
                                  </span>
                                  <span className="rounded border border-[#27272a] bg-[#09090b] px-2 py-0.5 text-[10px] uppercase text-[#a1a1aa]">
                                    {activeDeployment.aiAnalysis.confidence}{" "}
                                    confidence
                                  </span>
                                </div>
                              ) : (
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={analyzeMutation.isPending}
                                  onClick={() =>
                                    analyzeMutation.mutate(activeDeployment.id)
                                  }
                                  className="h-7 gap-1.5 bg-[#fafafa] text-xs text-[#09090b] hover:bg-[#fafafa]/90"
                                >
                                  {analyzeMutation.isPending ? (
                                    <>
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                      Analyzing...
                                    </>
                                  ) : (
                                    <>
                                      <Sparkles className="h-3 w-3" />
                                      Analyze Failure with AI
                                    </>
                                  )}
                                </Button>
                              )}
                            </div>

                            {activeDeployment.aiAnalysis && (
                              <div className="mt-3 space-y-2.5 text-xs">
                                <p className="font-medium text-[#fafafa]">
                                  {activeDeployment.aiAnalysis.summary}
                                </p>
                                <p className="text-[#a1a1aa]">
                                  {activeDeployment.aiAnalysis.rootCause}
                                </p>

                                <ol className="list-decimal space-y-1 pl-4 text-[#d4d4d8]">
                                  {activeDeployment.aiAnalysis.steps.map(
                                    (step, i) => (
                                      <li key={i}>{step}</li>
                                    ),
                                  )}
                                </ol>

                                {activeDeployment.aiAnalysis
                                  .suggestedConfigPatch?.missingEnvKeys &&
                                  activeDeployment.aiAnalysis
                                    .suggestedConfigPatch.missingEnvKeys
                                    .length > 0 && (
                                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                      <span className="text-[11px] text-amber-300">
                                        Missing Env Keys:
                                      </span>
                                      {activeDeployment.aiAnalysis.suggestedConfigPatch.missingEnvKeys.map(
                                        (k) => (
                                          <span
                                            key={k}
                                            className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300"
                                          >
                                            {k}
                                          </span>
                                        ),
                                      )}
                                    </div>
                                  )}

                                {activeDeployment.aiAnalysis
                                  .suggestedConfigPatch &&
                                  (activeDeployment.aiAnalysis
                                    .suggestedConfigPatch.buildCommand ||
                                    activeDeployment.aiAnalysis
                                      .suggestedConfigPatch.startCommand ||
                                    activeDeployment.aiAnalysis
                                      .suggestedConfigPatch.port ||
                                    activeDeployment.aiAnalysis
                                      .suggestedConfigPatch.rootDirectory) && (
                                    <div className="pt-1">
                                      <Button
                                        type="button"
                                        size="sm"
                                        disabled={
                                          applyFixAndRedeployMutation.isPending
                                        }
                                        onClick={() => {
                                          const p =
                                            activeDeployment.aiAnalysis!
                                              .suggestedConfigPatch!;
                                          applyFixAndRedeployMutation.mutate({
                                            deploymentId: activeDeployment.id,
                                            patch: {
                                              ...(p.buildCommand !== undefined
                                                ? { buildCommand: p.buildCommand }
                                                : {}),
                                              ...(p.startCommand !== undefined
                                                ? { startCommand: p.startCommand }
                                                : {}),
                                              ...(p.port !== undefined
                                                ? { port: p.port }
                                                : {}),
                                              ...(p.rootDirectory !== undefined
                                                ? {
                                                    rootDirectory:
                                                      p.rootDirectory,
                                                  }
                                                : {}),
                                            },
                                          });
                                        }}
                                        className="h-7 gap-1.5 bg-[#fafafa] text-xs text-[#09090b] hover:bg-[#fafafa]/90"
                                      >
                                        {applyFixAndRedeployMutation.isPending ? (
                                          <Loader2 className="h-3 w-3 animate-spin" />
                                        ) : (
                                          <Wrench className="h-3 w-3" />
                                        )}
                                        Apply Suggested Fix &amp; Redeploy
                                      </Button>
                                    </div>
                                  )}
                              </div>
                            )}
                          </div>
                        )}

                        <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded border border-[#27272a] bg-[#050507] p-3 font-mono text-[11px] leading-relaxed text-[#d4d4d8]">
                          {activeDeployment.logs || "Waiting for build logs..."}
                        </pre>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
