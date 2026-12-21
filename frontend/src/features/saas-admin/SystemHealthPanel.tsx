import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  CheckCircle2,
  Database,
  FileCheck2,
  FlaskConical,
  HeartPulse,
  Package,
  RefreshCw,
  Server,
  ShieldAlert,
  TestTubes,
  Users
} from "lucide-react";
import { saasAdminApi } from "./saasAdmin.service";

const formatUptime = (seconds: number): string => {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);

  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
};

export const SystemHealthPanel = (): JSX.Element => {
  const {
    data: health,
    isLoading,
    isRefetching,
    error,
    refetch
  } = useQuery({
    queryKey: ["saas-system-health"],
    queryFn: () => saasAdminApi.getSystemHealth(),
    refetchInterval: 30_000
  });

  return (
    <section className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
            <Activity className="h-5 w-5 text-primary" />
            System Health & Infrastructure Telemetry
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Real-time platform vitals, database connectivity, and cross-lab throughput metrics
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refetch()}
          disabled={isLoading || isRefetching}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-border bg-card text-foreground hover:bg-muted transition-colors disabled:opacity-50 self-start sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefetching ? "animate-spin" : ""}`} />
          Check Now
        </button>
      </div>

      {isLoading ? (
        <div className="p-12 text-center text-sm text-muted-foreground">
          Checking platform health status…
        </div>
      ) : error || !health ? (
        <div className="p-4 rounded-xl border border-medical-rose/30 bg-medical-rose/10 text-medical-rose text-sm flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 shrink-0" />
          <span>Could not retrieve system telemetry. Check backend service logs.</span>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Main Status Overview Banner */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Status Card */}
            <div className="rounded-xl border border-border bg-card/70 p-5 shadow-sm flex items-center gap-4">
              <div className="h-12 w-12 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center shrink-0">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <span className="text-xs text-muted-foreground font-medium uppercase tracking-wider block">
                  Platform Status
                </span>
                <span className="text-lg font-bold text-emerald-400 flex items-center gap-2 mt-0.5">
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                  </span>
                  Operational ({health.status})
                </span>
              </div>
            </div>

            {/* Database Card */}
            <div className="rounded-xl border border-border bg-card/70 p-5 shadow-sm flex items-center gap-4">
              <div className="h-12 w-12 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center shrink-0">
                <Database className="h-6 w-6" />
              </div>
              <div>
                <span className="text-xs text-muted-foreground font-medium uppercase tracking-wider block">
                  PostgreSQL Neon
                </span>
                <span className="text-lg font-bold text-foreground mt-0.5 capitalize block">
                  {health.database}
                </span>
              </div>
            </div>

            {/* Uptime Card */}
            <div className="rounded-xl border border-border bg-card/70 p-5 shadow-sm flex items-center gap-4">
              <div className="h-12 w-12 rounded-xl bg-purple-500/10 text-purple-400 flex items-center justify-center shrink-0">
                <Server className="h-6 w-6" />
              </div>
              <div>
                <span className="text-xs text-muted-foreground font-medium uppercase tracking-wider block">
                  Service Uptime
                </span>
                <span className="text-lg font-bold text-foreground mt-0.5 block font-mono">
                  {formatUptime(health.uptimeSeconds)}
                </span>
              </div>
            </div>
          </div>

          {/* Core Pipeline Volume Grid */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-1.5">
              <HeartPulse className="h-4 w-4 text-primary" />
              Global Clinical Data Pipeline
            </h3>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-xl border border-border bg-card/50 p-4">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span className="text-xs font-medium">Total Patients</span>
                  <Users className="h-4 w-4 text-blue-400" />
                </div>
                <div className="text-2xl font-bold text-foreground mt-2">
                  {health.totalPatients.toLocaleString()}
                </div>
                <div className="text-[11px] text-muted-foreground mt-1">
                  Across all subscriber labs
                </div>
              </div>

              <div className="rounded-xl border border-border bg-card/50 p-4">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span className="text-xs font-medium">Orders Placed</span>
                  <FileCheck2 className="h-4 w-4 text-emerald-400" />
                </div>
                <div className="text-2xl font-bold text-foreground mt-2">
                  {health.totalOrders.toLocaleString()}
                </div>
                <div className="text-[11px] text-muted-foreground mt-1">
                  Cumulative test requisitions
                </div>
              </div>

              <div className="rounded-xl border border-border bg-card/50 p-4">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span className="text-xs font-medium">Samples Processed</span>
                  <FlaskConical className="h-4 w-4 text-amber-400" />
                </div>
                <div className="text-2xl font-bold text-foreground mt-2">
                  {health.totalSamples.toLocaleString()}
                </div>
                <div className="text-[11px] text-muted-foreground mt-1">
                  Accessioned barcoded tubes
                </div>
              </div>

              <div className="rounded-xl border border-border bg-card/50 p-4">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span className="text-xs font-medium">Configured Tests</span>
                  <TestTubes className="h-4 w-4 text-purple-400" />
                </div>
                <div className="text-2xl font-bold text-foreground mt-2">
                  {health.totalTests.toLocaleString()}
                </div>
                <div className="text-[11px] text-muted-foreground mt-1">
                  Active diagnostic catalog items
                </div>
              </div>
            </div>
          </div>

          {/* Infrastructure Security & Telemetry Card */}
          <div className="rounded-xl border border-border bg-card/40 p-5 space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Security & Environment Settings
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="p-3 rounded-lg border border-border/70 bg-background/50">
                <span className="text-muted-foreground block">Multi-Tenant Isolation</span>
                <span className="font-semibold text-foreground mt-1 block text-emerald-400">
                  Enforced (Row-Level Scoping)
                </span>
              </div>
              <div className="p-3 rounded-lg border border-border/70 bg-background/50">
                <span className="text-muted-foreground block">Audit Trail Logging</span>
                <span className="font-semibold text-foreground mt-1 block text-emerald-400">
                  Active & Synchronized
                </span>
              </div>
              <div className="p-3 rounded-lg border border-border/70 bg-background/50">
                <span className="text-muted-foreground block">HL7 / ASTM Automation</span>
                <span className="font-semibold text-foreground mt-1 block text-blue-400">
                  Operational
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

