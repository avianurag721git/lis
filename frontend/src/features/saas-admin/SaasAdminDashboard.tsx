import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowUpRight,
  Building2,
  CreditCard,
  DollarSign,
  ExternalLink,
  FileText,
  FlaskConical,
  Globe,
  Package,
  Plus,
  Shield,
  Sparkles,
  Users
} from "lucide-react";
import { SkeletonStatGrid } from "../../components/ui/Skeleton";
import { saasAdminApi } from "./saasAdmin.service";
import { tenantService } from "../../modules/tenant/tenant.service";

const StatCard = ({
  label,
  value,
  subtext,
  icon,
  trend
}: {
  label: string;
  value: string | number;
  subtext?: string;
  icon: React.ReactNode;
  trend?: string;
}): JSX.Element => (
  <div className="rounded-xl border border-border bg-card/70 p-4 shadow-sm hover:border-primary/30 transition-all flex flex-col justify-between">
    <div className="flex items-center justify-between">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
        {icon}
      </div>
    </div>
    <div className="mt-3">
      <div className="text-2xl font-bold tracking-tight text-foreground">{value}</div>
      {subtext && <p className="text-[11px] text-muted-foreground mt-0.5">{subtext}</p>}
      {trend && (
        <span className="inline-flex items-center text-[10px] text-emerald-400 font-medium mt-1">
          {trend}
        </span>
      )}
    </div>
  </div>
);

export const SaasAdminDashboard = ({
  onNavigateTab
}: {
  onNavigateTab?: (tab: string, tenantId?: string) => void;
}): JSX.Element => {
  const [selectedTenantId, setSelectedTenantId] = useState<string>("all");

  const { data, isLoading, error } = useQuery({
    queryKey: ["saas-overview"],
    queryFn: () => saasAdminApi.getOverview()
  });

  const tenantsQuery = useQuery({
    queryKey: ["saas-tenants-list"],
    queryFn: () => saasAdminApi.listTenants()
  });

  if (isLoading) return <SkeletonStatGrid count={5} />;
  if (error) return <p className="status-error p-4 rounded-xl border">Failed to load platform overview.</p>;
  if (!data) return <></>;

  const totalLabs = data.totalTenants || 1;
  const starterCount = data.planBreakdown?.STARTER ?? 0;
  const proCount = data.planBreakdown?.PRO ?? 0;
  const enterpriseCount = data.planBreakdown?.ENTERPRISE ?? 0;

  const selectedTenant =
    selectedTenantId !== "all"
      ? tenantsQuery.data?.find((t) => t.id === selectedTenantId)
      : null;

  return (
    <section className="space-y-6">
      {/* Platform Welcome Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-primary/20 text-primary border border-primary/30">
              <Sparkles className="h-3 w-3" />
              SaaS Multi-Tenant Operations Center
            </div>
            <h2 className="text-xl font-bold text-foreground tracking-tight">
              Platform Master Console
            </h2>
            <p className="text-xs text-muted-foreground max-w-xl">
              Centralized tenant management, tier quotas, recurring subscription billing, and real-time clinical telemetry across all connected diagnostic centers.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            {onNavigateTab && (
              <>
                <button
                  type="button"
                  onClick={() => onNavigateTab("tenants")}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-card text-xs font-medium text-foreground hover:bg-muted transition-colors shadow-sm"
                >
                  <Building2 className="h-3.5 w-3.5 text-primary" />
                  View Labs
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab("onboard")}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:brightness-110 active:scale-95 transition-all shadow-sm"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Onboard Lab
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Scope Selector: Consolidated vs Single Lab Inspection */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/60 p-3.5 shadow-sm">
        <div className="flex items-center gap-2.5">
          <Globe className="h-4 w-4 text-primary" />
          <span className="text-xs font-bold text-foreground">
            Platform Telemetry Scope:
          </span>
          <select
            value={selectedTenantId}
            onChange={(e) => setSelectedTenantId(e.target.value)}
            className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-primary shadow-sm"
          >
            <option value="all">🌐 All Subscribed Labs (Global Consolidated Data)</option>
            {tenantsQuery.data?.map((t) => (
              <option key={t.id} value={t.id}>
                🏢 {t.name} ({t.plan} Plan · {t.subscriptionStatus})
              </option>
            ))}
          </select>
        </div>

        {selectedTenant ? (
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-cyan-600 dark:text-cyan-400">
              Showing single-lab metrics
            </span>
            <button
              type="button"
              onClick={() => setSelectedTenantId("all")}
              className="text-xs text-muted-foreground hover:text-foreground underline"
            >
              Reset to All Labs
            </button>
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">
            Aggregating data across all {data.totalTenants} subscriber laboratories
          </span>
        )}
      </div>

      {/* Scoped Single-Tenant Focus Card */}
      {selectedTenant && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-primary/30 bg-primary/10 p-4 shadow-sm animate-in fade-in">
          <div className="flex items-start sm:items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/20 text-primary">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-foreground">{selectedTenant.name}</h3>
                <span className="rounded bg-primary/20 px-2 py-0.5 text-[10px] font-semibold text-primary uppercase">
                  {selectedTenant.plan}
                </span>
                <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-400 uppercase">
                  {selectedTenant.subscriptionStatus}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Tenant Slug: <code className="font-mono text-primary font-semibold">{selectedTenant.id}</code> · Allowed Branches: {selectedTenant.maxBranches ?? 1} · Staff Capacity: {selectedTenant.activeUsers} / {selectedTenant.maxUsers ?? 10} Users
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab?.("tenants", selectedTenant.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:brightness-110 transition-all shadow-sm"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Inspect Tenant 360°
            </button>
            <button
              type="button"
              onClick={() => {
                tenantService.setTenantId(selectedTenant.id);
                window.location.href = "/orders";
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted transition-colors"
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              Launch Lab Workspace
            </button>
          </div>
        </div>
      )}

      {/* Primary KPI Metrics: Dynamically responsive to Global vs Selected Tenant */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        <StatCard
          label={selectedTenant ? "Active Tenant" : "Total Subscribed Labs"}
          value={selectedTenant ? 1 : data.totalTenants}
          subtext={selectedTenant ? selectedTenant.name : `${data.activeTenants} actively operating`}
          icon={<Building2 size={18} />}
        />
        <StatCard
          label={selectedTenant ? "Monthly Subscription Fee" : "Monthly Recurring Revenue"}
          value={`$${(selectedTenant ? selectedTenant.mrrUsd : data.mrrUsd).toLocaleString()}`}
          subtext={selectedTenant ? `${selectedTenant.plan} Plan` : "Active SaaS subscriptions"}
          icon={<DollarSign size={18} />}
          trend={selectedTenant ? "Active billing" : "+100% active retention"}
        />
        <StatCard
          label={selectedTenant ? "Active Staff Accounts" : "Active Users (30d)"}
          value={selectedTenant ? selectedTenant.activeUsers : data.totalActiveUsers}
          subtext={selectedTenant ? `Quota: ${selectedTenant.maxUsers ?? 10} users limit` : "Staff & clinicians online"}
          icon={<Users size={18} />}
        />
        <StatCard
          label={selectedTenant ? "Lab Sample Volume" : "Monthly Samples"}
          value={selectedTenant ? selectedTenant.sampleVolumeMonth : data.totalSampleVolumeMonth}
          subtext={selectedTenant ? "Throughput for this lab" : "Throughput in last 30 days"}
          icon={<FlaskConical size={18} />}
        />
        <StatCard
          label={selectedTenant ? "Allowed Lab Branches" : "Total Patients Managed"}
          value={selectedTenant ? (selectedTenant.maxBranches ?? 1) : (data.totalPatients ?? 0).toLocaleString()}
          subtext={selectedTenant ? "Max physical branches allowed" : "Cross-tenant clinical records"}
          icon={selectedTenant ? <Building2 size={18} /> : <FileText size={18} />}
        />
      </div>

      {/* Subscription Breakdown & Quick Health Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Tier Distribution Card */}
        <div className="rounded-xl border border-border bg-card/60 p-5 shadow-sm space-y-4 lg:col-span-2">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-primary" />
                Subscription Plan Distribution
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Breakdown of active customer accounts by tier
              </p>
            </div>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab("subscriptions")}
                className="text-xs text-primary hover:underline flex items-center gap-1 font-medium"
              >
                Billing details <ArrowUpRight className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="space-y-3 pt-1">
            {/* Enterprise */}
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-medium text-foreground flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-purple-500" />
                  Enterprise Tier ($799/mo)
                </span>
                <span className="text-muted-foreground font-mono">
                  {enterpriseCount} labs ({Math.round((enterpriseCount / totalLabs) * 100)}%)
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-purple-500 rounded-full transition-all"
                  style={{ width: `${(enterpriseCount / totalLabs) * 100}%` }}
                />
              </div>
            </div>

            {/* Pro */}
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-medium text-foreground flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-blue-500" />
                  Pro Tier ($299/mo)
                </span>
                <span className="text-muted-foreground font-mono">
                  {proCount} labs ({Math.round((proCount / totalLabs) * 100)}%)
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-blue-500 rounded-full transition-all"
                  style={{ width: `${(proCount / totalLabs) * 100}%` }}
                />
              </div>
            </div>

            {/* Starter */}
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-medium text-foreground flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  Starter Tier ($99/mo)
                </span>
                <span className="text-muted-foreground font-mono">
                  {starterCount} labs ({Math.round((starterCount / totalLabs) * 100)}%)
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all"
                  style={{ width: `${(starterCount / totalLabs) * 100}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Global Catalog & Telemetry Summary Card */}
        <div className="rounded-xl border border-border bg-card/60 p-5 shadow-sm space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Package className="h-4 w-4 text-primary" />
              Global Catalog & System Health
            </h3>
            <p className="text-xs text-muted-foreground">
              Total pathology definitions & cumulative platform volume:
            </p>

            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-muted/40 border border-border/60 text-xs">
                <span className="text-muted-foreground">Orders Placed</span>
                <span className="font-bold text-foreground font-mono">
                  {(data.totalOrders ?? 0).toLocaleString()}
                </span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-muted/40 border border-border/60 text-xs">
                <span className="text-muted-foreground">Tests Configured</span>
                <span className="font-bold text-foreground font-mono">
                  {(data.totalTests ?? 0).toLocaleString()}
                </span>
              </div>
            </div>
          </div>

          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab("health")}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-medium text-foreground transition-colors mt-2"
            >
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
              Open Live Telemetry Dashboard
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
