import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Server as ServerIcon,
  Container,
  Boxes,
  Plus,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Clock,
  Copy,
  Check,
  Trash2,
  PlugZap,
  X,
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
import { serversApi, type Server, type ServerStatus } from "@/lib/api";

const STATUS_BADGES: Record<
  ServerStatus,
  { label: string; className: string; icon: typeof CheckCircle2 }
> = {
  connected: {
    label: "Connected",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
    icon: CheckCircle2,
  },
  pending: {
    label: "Pending",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    icon: Clock,
  },
  error: {
    label: "Error",
    className: "border-red-500/30 bg-red-500/10 text-red-400",
    icon: AlertCircle,
  },
};

export function ServersPage() {
  const queryClient = useQueryClient();
  const [showAddForm, setShowAddForm] = useState(false);
  const [activeTab, setActiveTab] = useState<"docker" | "kubernetes">("docker");
  const [createdServer, setCreatedServer] = useState<Server | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [testFeedback, setTestFeedback] = useState<
    Record<string, { connected: boolean; message: string }>
  >({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Docker form state
  const [dockerName, setDockerName] = useState("");
  const [host, setHost] = useState("");
  const [sshPort, setSshPort] = useState(22);
  const [sshUser, setSshUser] = useState("ubuntu");

  // Kubernetes form state
  const [k8sName, setK8sName] = useState("");
  const [namespace, setNamespace] = useState("default");
  const [kubeconfig, setKubeconfig] = useState("");

  const { data: servers = [], isLoading } = useQuery({
    queryKey: ["servers"],
    queryFn: () => serversApi.list(),
  });

  const createDockerMutation = useMutation({
    mutationFn: () =>
      serversApi.createDocker({
        name: dockerName.trim(),
        host: host.trim(),
        sshPort: Number(sshPort) || 22,
        sshUser: sshUser.trim(),
      }),
    onSuccess: (server) => {
      queryClient.invalidateQueries({ queryKey: ["servers"] });
      setCreatedServer(server);
      setErrorMsg(null);
      setDockerName("");
      setHost("");
      setSshPort(22);
      setSshUser("ubuntu");
    },
    onError: (err: unknown) => {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to create Docker server",
      );
    },
  });

  const createK8sMutation = useMutation({
    mutationFn: () =>
      serversApi.createKubernetes({
        name: k8sName.trim(),
        namespace: namespace.trim() || "default",
        kubeconfig: kubeconfig.trim(),
      }),
    onSuccess: (server) => {
      queryClient.invalidateQueries({ queryKey: ["servers"] });
      setCreatedServer(server);
      setErrorMsg(null);
      setK8sName("");
      setNamespace("default");
      setKubeconfig("");
    },
    onError: (err: unknown) => {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Failed to add Kubernetes cluster",
      );
    },
  });

  const testMutation = useMutation({
    mutationFn: (id: string) => serversApi.testConnection(id),
    onSuccess: (res, id) => {
      queryClient.invalidateQueries({ queryKey: ["servers"] });
      setTestFeedback((prev) => ({
        ...prev,
        [id]: { connected: res.connected, message: res.message },
      }));
    },
    onError: (err: unknown, id) => {
      setTestFeedback((prev) => ({
        ...prev,
        [id]: {
          connected: false,
          message:
            err instanceof Error ? err.message : "Connection test failed",
        },
      }));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => serversApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["servers"] });
    },
  });

  const copyText = async (text: string, which: "key" | "cmd") => {
    await navigator.clipboard.writeText(text);
    if (which === "key") {
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    } else {
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 2000);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-[#fafafa]">
            Servers &amp; Clusters
          </h1>
          <p className="mt-1 text-sm text-[#a1a1aa]">
            Connect Docker VPS hosts via SSH or Kubernetes clusters for
            deployments.
          </p>
        </div>

        <Button
          size="sm"
          onClick={() => {
            setShowAddForm((v) => !v);
            setCreatedServer(null);
            setErrorMsg(null);
          }}
          className="gap-1.5 bg-[#fafafa] text-xs text-[#09090b] hover:bg-[#fafafa]/90"
        >
          {showAddForm ? (
            <>
              <X className="h-3.5 w-3.5" />
              Close
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" />
              Add Server
            </>
          )}
        </Button>
      </div>

      {/* Add Server / Cluster Panel */}
      {showAddForm && (
        <Card className="border-[#27272a] bg-[#111113]">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-[#fafafa]">
              Connect Deployment Target
            </CardTitle>
            <CardDescription className="text-xs text-[#a1a1aa]">
              Choose Docker (Ubuntu/Linux VPS over SSH) or a Kubernetes cluster.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            {createdServer ? (
              <div className="space-y-4 rounded-md border border-[#27272a] bg-[#09090b] p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-medium text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" />
                    {createdServer.name} created
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setCreatedServer(null);
                      setShowAddForm(false);
                    }}
                    className="h-7 border-[#27272a] text-xs text-[#a1a1aa]"
                  >
                    Done
                  </Button>
                </div>

                {createdServer.type === "docker" && createdServer.publicKey && (
                  <div className="space-y-3">
                    <p className="text-xs text-[#a1a1aa]">
                      Add this generated SSH public key to{" "}
                      <code className="text-[#fafafa]">
                        ~/.ssh/authorized_keys
                      </code>{" "}
                      on <code className="text-[#fafafa]">{createdServer.host}</code>:
                    </p>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] text-[#71717a]">
                          Public Key
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            copyText(createdServer.publicKey!, "key")
                          }
                          className="h-6 px-2 text-[11px] text-[#a1a1aa] hover:text-[#fafafa]"
                        >
                          {copiedKey ? (
                            <Check className="mr-1 h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="mr-1 h-3 w-3" />
                          )}
                          {copiedKey ? "Copied" : "Copy Key"}
                        </Button>
                      </div>
                      <pre className="overflow-x-auto rounded border border-[#27272a] bg-[#111113] p-2.5 font-mono text-[11px] text-[#fafafa]">
                        {createdServer.publicKey}
                      </pre>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] text-[#71717a]">
                          Setup Command
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            copyText(
                              `echo "${createdServer.publicKey}" >> ~/.ssh/authorized_keys`,
                              "cmd",
                            )
                          }
                          className="h-6 px-2 text-[11px] text-[#a1a1aa] hover:text-[#fafafa]"
                        >
                          {copiedCmd ? (
                            <Check className="mr-1 h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="mr-1 h-3 w-3" />
                          )}
                          {copiedCmd ? "Copied" : "Copy Command"}
                        </Button>
                      </div>
                      <pre className="overflow-x-auto rounded border border-[#27272a] bg-[#111113] p-2.5 font-mono text-[11px] text-[#a1a1aa]">
                        {`echo "${createdServer.publicKey}" >> ~/.ssh/authorized_keys`}
                      </pre>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-3 pt-1">
                  <Button
                    size="sm"
                    disabled={testMutation.isPending}
                    onClick={() => testMutation.mutate(createdServer.id)}
                    className="gap-1.5 bg-[#fafafa] text-xs text-[#09090b] hover:bg-[#fafafa]/90"
                  >
                    {testMutation.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <PlugZap className="h-3.5 w-3.5" />
                    )}
                    Verify Connection
                  </Button>

                  {testFeedback[createdServer.id] && (
                    <span
                      className={`text-xs ${
                        testFeedback[createdServer.id].connected
                          ? "text-emerald-400"
                          : "text-red-400"
                      }`}
                    >
                      {testFeedback[createdServer.id].message}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2 rounded-md border border-[#27272a] bg-[#09090b] p-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab("docker")}
                    className={`flex items-center justify-center gap-2 rounded py-1.5 text-xs font-medium transition-colors ${
                      activeTab === "docker"
                        ? "bg-[#27272a] text-[#fafafa]"
                        : "text-[#a1a1aa] hover:text-[#fafafa]"
                    }`}
                  >
                    <Container className="h-3.5 w-3.5" />
                    Docker (Ubuntu VPS)
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("kubernetes")}
                    className={`flex items-center justify-center gap-2 rounded py-1.5 text-xs font-medium transition-colors ${
                      activeTab === "kubernetes"
                        ? "bg-[#27272a] text-[#fafafa]"
                        : "text-[#a1a1aa] hover:text-[#fafafa]"
                    }`}
                  >
                    <Boxes className="h-3.5 w-3.5" />
                    Kubernetes Cluster
                  </button>
                </div>

                {errorMsg && (
                  <div className="rounded-md border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-400">
                    {errorMsg}
                  </div>
                )}

                {activeTab === "docker" ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      createDockerMutation.mutate();
                    }}
                    className="space-y-4"
                  >
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label
                          htmlFor="dockerName"
                          className="text-xs text-[#a1a1aa]"
                        >
                          Server Name
                        </Label>
                        <Input
                          id="dockerName"
                          required
                          value={dockerName}
                          onChange={(e) => setDockerName(e.target.value)}
                          placeholder="Production Ubuntu VPS"
                          className="border-[#27272a] bg-[#09090b] text-xs text-[#fafafa]"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="host" className="text-xs text-[#a1a1aa]">
                          Host / IP Address
                        </Label>
                        <Input
                          id="host"
                          required
                          value={host}
                          onChange={(e) => setHost(e.target.value)}
                          placeholder="203.0.113.10"
                          className="border-[#27272a] bg-[#09090b] font-mono text-xs text-[#fafafa]"
                        />
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label
                          htmlFor="sshUser"
                          className="text-xs text-[#a1a1aa]"
                        >
                          SSH User
                        </Label>
                        <Input
                          id="sshUser"
                          required
                          value={sshUser}
                          onChange={(e) => setSshUser(e.target.value)}
                          placeholder="ubuntu"
                          className="border-[#27272a] bg-[#09090b] font-mono text-xs text-[#fafafa]"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label
                          htmlFor="sshPort"
                          className="text-xs text-[#a1a1aa]"
                        >
                          SSH Port
                        </Label>
                        <Input
                          id="sshPort"
                          type="number"
                          min={1}
                          max={65535}
                          required
                          value={sshPort}
                          onChange={(e) => setSshPort(Number(e.target.value))}
                          className="border-[#27272a] bg-[#09090b] font-mono text-xs text-[#fafafa]"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <Button
                        type="submit"
                        size="sm"
                        disabled={createDockerMutation.isPending}
                        className="bg-[#fafafa] text-xs text-[#09090b] hover:bg-[#fafafa]/90"
                      >
                        {createDockerMutation.isPending ? (
                          <>
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            Generating SSH Key...
                          </>
                        ) : (
                          "Create & Generate SSH Key"
                        )}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      createK8sMutation.mutate();
                    }}
                    className="space-y-4"
                  >
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label
                          htmlFor="k8sName"
                          className="text-xs text-[#a1a1aa]"
                        >
                          Cluster Name
                        </Label>
                        <Input
                          id="k8sName"
                          required
                          value={k8sName}
                          onChange={(e) => setK8sName(e.target.value)}
                          placeholder="Prod Cluster"
                          className="border-[#27272a] bg-[#09090b] text-xs text-[#fafafa]"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label
                          htmlFor="namespace"
                          className="text-xs text-[#a1a1aa]"
                        >
                          Namespace
                        </Label>
                        <Input
                          id="namespace"
                          required
                          value={namespace}
                          onChange={(e) => setNamespace(e.target.value)}
                          placeholder="default"
                          className="border-[#27272a] bg-[#09090b] font-mono text-xs text-[#fafafa]"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label
                        htmlFor="kubeconfig"
                        className="text-xs text-[#a1a1aa]"
                      >
                        Kubeconfig (YAML)
                      </Label>
                      <textarea
                        id="kubeconfig"
                        required
                        rows={6}
                        value={kubeconfig}
                        onChange={(e) => setKubeconfig(e.target.value)}
                        placeholder="apiVersion: v1&#10;kind: Config&#10;..."
                        className="w-full rounded-md border border-[#27272a] bg-[#09090b] p-2.5 font-mono text-xs text-[#fafafa] placeholder:text-[#52525b] focus:outline-none focus:ring-1 focus:ring-[#fafafa]/20"
                      />
                    </div>

                    <div className="flex justify-end">
                      <Button
                        type="submit"
                        size="sm"
                        disabled={createK8sMutation.isPending}
                        className="bg-[#fafafa] text-xs text-[#09090b] hover:bg-[#fafafa]/90"
                      >
                        {createK8sMutation.isPending ? (
                          <>
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            Encrypting &amp; Saving...
                          </>
                        ) : (
                          "Save Cluster"
                        )}
                      </Button>
                    </div>
                  </form>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Server List */}
      {isLoading ? (
        <div className="flex h-40 items-center justify-center text-xs text-[#a1a1aa]">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Loading servers...
        </div>
      ) : servers.length === 0 ? (
        <Card className="border-[#27272a] bg-[#111113]">
          <CardContent className="flex flex-col items-center justify-center py-14">
            <div className="rounded-full border border-[#27272a] bg-[#09090b] p-3">
              <ServerIcon className="h-5 w-5 text-[#71717a]" />
            </div>
            <p className="mt-3 text-sm text-[#a1a1aa]">
              No servers or clusters connected
            </p>
            <p className="mt-1 text-xs text-[#71717a]">
              Add a Docker VPS or Kubernetes cluster to bind your projects.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {servers.map((server) => {
            const badge = STATUS_BADGES[server.status] || STATUS_BADGES.pending;
            const StatusIcon = badge.icon;
            const feedback = testFeedback[server.id];

            return (
              <Card
                key={server.id}
                className="border-[#27272a] bg-[#111113]"
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="rounded-md border border-[#27272a] bg-[#09090b] p-2 text-[#a1a1aa]">
                        {server.type === "kubernetes" ? (
                          <Boxes className="h-4 w-4" />
                        ) : (
                          <Container className="h-4 w-4" />
                        )}
                      </div>
                      <div>
                        <CardTitle className="text-sm font-medium text-[#fafafa]">
                          {server.name}
                        </CardTitle>
                        <CardDescription className="font-mono text-[11px] text-[#71717a]">
                          {server.type === "docker"
                            ? `${server.sshUser}@${server.host}:${server.sshPort}`
                            : `Kubernetes • ns: ${server.namespace || "default"}`}
                        </CardDescription>
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.className}`}
                    >
                      <StatusIcon className="h-3 w-3" />
                      {badge.label}
                    </span>
                  </div>
                </CardHeader>

                <CardContent className="space-y-3 pt-0">
                  {feedback && (
                    <div
                      className={`rounded border px-2.5 py-1.5 text-[11px] ${
                        feedback.connected
                          ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-400"
                          : "border-red-500/20 bg-red-500/10 text-red-400"
                      }`}
                    >
                      {feedback.message}
                    </div>
                  )}

                  <div className="flex items-center justify-between border-t border-[#27272a]/50 pt-3">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={
                        testMutation.isPending &&
                        testMutation.variables === server.id
                      }
                      onClick={() => testMutation.mutate(server.id)}
                      className="h-7 gap-1.5 border-[#27272a] text-xs text-[#fafafa] hover:bg-[#27272a]/40"
                    >
                      {testMutation.isPending &&
                      testMutation.variables === server.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <PlugZap className="h-3 w-3" />
                      )}
                      Test Connection
                    </Button>

                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={deleteMutation.isPending}
                      onClick={() => deleteMutation.mutate(server.id)}
                      className="h-7 w-7 p-0 text-[#71717a] hover:bg-red-500/10 hover:text-red-400"
                      title="Delete server"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
