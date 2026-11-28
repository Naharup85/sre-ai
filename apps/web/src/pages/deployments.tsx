import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Rocket,
  Loader2,
  ExternalLink,
  AlertCircle,
  Clock,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  RotateCcw,
  ArrowRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  deploymentsApi,
  type DeploymentStatus,
  type DeploymentTrigger,
} from "@/lib/api";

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

export function DeploymentsPage() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data: deployments = [], isLoading } = useQuery({
    queryKey: ["allDeployments"],
    queryFn: () => deploymentsApi.listAll(),
    refetchInterval: (query) => {
      const list = query.state.data || [];
      return list.some((d) => IN_PROGRESS_STATUSES.has(d.status)) ? 2000 : false;
    },
  });

  const { data: activeDeployment } = useQuery({
    queryKey: ["deployment", selectedId],
    queryFn: () => deploymentsApi.get(selectedId!),
    enabled: Boolean(selectedId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status && IN_PROGRESS_STATUSES.has(status) ? 2000 : false;
    },
  });

  const redeployMutation = useMutation({
    mutationFn: (id: string) => deploymentsApi.redeploy(id),
    onSuccess: (dep) => {
      setActionError(null);
      setSelectedId(dep.id);
      queryClient.invalidateQueries({ queryKey: ["allDeployments"] });
    },
    onError: (err: unknown) => {
      setActionError(err instanceof Error ? err.message : "Failed to redeploy");
    },
  });

  const rollbackMutation = useMutation({
    mutationFn: (id: string) => deploymentsApi.rollback(id),
    onSuccess: (dep) => {
      setActionError(null);
      setSelectedId(dep.id);
      queryClient.invalidateQueries({ queryKey: ["allDeployments"] });
    },
    onError: (err: unknown) => {
      setActionError(err instanceof Error ? err.message : "Failed to rollback");
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold text-[#fafafa]">Deployments</h1>
        <p className="mt-1 text-sm text-[#a1a1aa]">
          Monitor live builds, logs, and deployment history across all your
          projects.
        </p>
      </div>

      {actionError && (
        <div className="rounded-md border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-400">
          {actionError}
        </div>
      )}

      <Card className="border-[#27272a] bg-[#111113]">
        <CardHeader className="pb-4">
          <CardTitle className="text-sm font-medium text-[#fafafa]">
            Recent Deployments ({deployments.length})
          </CardTitle>
          <CardDescription className="text-xs text-[#a1a1aa]">
            Click any deployment to inspect build &amp; runtime logs.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {isLoading ? (
            <div className="flex h-32 items-center justify-center text-xs text-[#a1a1aa]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading deployments...
            </div>
          ) : deployments.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-md border border-[#27272a] bg-[#09090b] py-14">
              <div className="rounded-full border border-[#27272a] bg-[#111113] p-3">
                <Rocket className="h-5 w-5 text-[#71717a]" />
              </div>
              <p className="mt-3 text-sm text-[#a1a1aa]">No deployments yet</p>
              <p className="mt-1 text-xs text-[#71717a]">
                Open a project and click &ldquo;Deploy&rdquo; to launch your
                first build.
              </p>
              <Button
                size="sm"
                asChild
                className="mt-4 bg-[#fafafa] text-xs text-[#09090b] hover:bg-[#fafafa]/90"
              >
                <Link to="/projects">Go to Projects</Link>
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              {deployments.map((dep) => {
                const statusStyle =
                  DEPLOY_STATUS_STYLES[dep.status] ||
                  DEPLOY_STATUS_STYLES.queued;
                const isSelected = selectedId === dep.id;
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
                      onClick={() => setSelectedId(isSelected ? null : dep.id)}
                      className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2.5 hover:bg-[#111113]"
                    >
                      <div className="flex flex-wrap items-center gap-2.5">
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

                        {dep.projectName && (
                          <Link
                            to={`/projects/${dep.projectId}`}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#fafafa] hover:underline"
                          >
                            {dep.projectName}
                            <ArrowRight className="h-2.5 w-2.5 text-[#71717a]" />
                          </Link>
                        )}

                        <span className="rounded border border-[#27272a] bg-[#111113] px-1.5 py-0.5 text-[10px] text-[#a1a1aa]">
                          {TRIGGER_LABELS[dep.trigger] || "Manual"}
                        </span>

                        <span className="font-mono text-xs text-[#a1a1aa]">
                          {dep.commitSha ? dep.commitSha.slice(0, 7) : "HEAD"}
                        </span>

                        {dep.commitMessage && (
                          <span className="max-w-xs truncate text-xs text-[#71717a]">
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
                          >
                            <RotateCcw className="h-2.5 w-2.5" />
                            Rollback
                          </Button>
                        )}

                        <span>{new Date(dep.createdAt).toLocaleString()}</span>
                        {isSelected ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </div>
                    </div>

                    {isSelected && activeDeployment && (
                      <div className="border-t border-[#27272a] p-3">
                        {activeDeployment.errorMessage && (
                          <div className="mb-2 rounded border border-red-500/20 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-400">
                            {activeDeployment.errorMessage}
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
