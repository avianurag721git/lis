import { FormEvent, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Layers,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Sliders,
  Sparkles,
  UserCheck,
  Users,
  Wand2,
  X
} from "lucide-react";
import { useTenant } from "../../modules/tenant/tenant.context";
import { saasAdminApi, TenantAdminRow, CreateTenantPayload } from "./saasAdmin.service";
import { Tenant360View } from "./Tenant360View";

const LIS_MODULES = [
  "patients",
  "orders",
  "samples",
  "lab_results",
  "billing",
  "b2b",
  "inventory",
  "pathologist",
  "analytics",
  "hl7_astm"
];

const FEATURE_FLAGS = [
  { key: "analytics", label: "Advanced Analytics Engine" },
  { key: "refunds", label: "Payment Refunds & Credits" },
  { key: "operations_console", label: "Operations Console" },
  { key: "advanced_audit", label: "Immutable Audit Logs" },
  { key: "api_bulk", label: "Bulk Integration API" }
];

const PLANS = ["STARTER", "PRO", "ENTERPRISE"] as const;

const LIVE_STATUSES = new Set(["ACTIVE", "TRIALING"]);

const generatePassword = (): string => {
  const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*";
  let pass = "";
  for (let i = 0; i < 12; i++) {
    pass += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return pass + "1A!";
};

export const TenantManagementTable = (): JSX.Element => {
  const queryClient = useQueryClient();
  const { setTenantId } = useTenant();

  const [searchParams, setSearchParams] = useSearchParams();
  const urlTenantId = searchParams.get("tenantId");

  // Selected Tenant for 360° Inspection
  const [selectedTenantId, setSelectedTenantIdState] = useState<string | null>(urlTenantId);

  useEffect(() => {
    if (urlTenantId) {
      setSelectedTenantIdState(urlTenantId);
    }
  }, [urlTenantId]);

  const setSelectedTenantId = (id: string | null) => {
    setSelectedTenantIdState(id);
    if (id) {
      setSearchParams({ tab: "tenants", tenantId: id });
    } else {
      setSearchParams({ tab: "tenants" });
    }
  };

  // Search & Filter state
  const [search, setSearch] = useState("");
  const [planFilter, setPlanFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  // Rich Provisioning Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createStep, setCreateStep] = useState<1 | 2 | 3>(1);

  // Form Fields
  const [name, setName] = useState("");
  const [subdomain, setSubdomain] = useState("");
  const [customDomain, setCustomDomain] = useState("");
  const [plan, setPlan] = useState<TenantAdminRow["plan"]>("PRO");
  const [maxUsers, setMaxUsers] = useState<number>(25);
  const [maxBranches, setMaxBranches] = useState<number>(3);
  const [selectedModules, setSelectedModules] = useState<string[]>([
    "patients",
    "orders",
    "samples",
    "lab_results",
    "billing"
  ]);
  const [featureFlags, setFeatureFlags] = useState<Record<string, boolean>>({
    analytics: true,
    refunds: true
  });
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("Password123!");
  const [showPassword, setShowPassword] = useState(false);
  const [labAddress, setLabAddress] = useState("");
  const [nablRegNo, setNablRegNo] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [seedClinicalCatalog, setSeedClinicalCatalog] = useState(true);

  // Limits Modal for quick edit
  const [editingTenant, setEditingTenant] = useState<TenantAdminRow | null>(null);
  const [editMaxUsers, setEditMaxUsers] = useState<number>(10);
  const [editMaxBranches, setEditMaxBranches] = useState<number>(1);
  const [editFeatureFlags, setEditFeatureFlags] = useState<Record<string, boolean>>({});

  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const {
    data: tenants = [],
    isLoading,
    isRefetching,
    error: listError,
    refetch
  } = useQuery({
    queryKey: ["saas-tenants"],
    queryFn: () => saasAdminApi.listTenants()
  });

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ["saas-tenants"] });
    void queryClient.invalidateQueries({ queryKey: ["saas-overview"] });
    void queryClient.invalidateQueries({ queryKey: ["saas-users"] });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      saasAdminApi.createTenant({
        name: name.trim(),
        subdomain: subdomain.trim().toLowerCase(),
        plan,
        customDomain: customDomain.trim() || null,
        maxUsers: Number(maxUsers),
        maxBranches: Number(maxBranches),
        enabledModules: selectedModules,
        featureFlags,
        adminName: adminName.trim() || undefined,
        adminEmail: adminEmail.trim() || undefined,
        adminPassword: adminPassword || undefined,
        seedClinicalCatalog,
        labAddress: labAddress.trim() || undefined,
        nablRegNo: nablRegNo.trim() || undefined,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined
      }),
    onSuccess: (data: any) => {
      invalidate();
      setNotice({ kind: "ok", text: `Laboratory "${name.trim()}" successfully provisioned and ready.` });
      setShowCreateModal(false);
      resetCreateForm();
      if (data?.tenant?.id) {
        setSelectedTenantId(data.tenant.id);
      }
    },
    onError: (err: any) => setNotice({ kind: "error", text: err?.response?.data?.message || "Failed to provision tenant. Subdomain may already exist." })
  });

  const patchMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown>; successText: string }) =>
      saasAdminApi.updateTenant(id, body),
    onSuccess: (_data, vars) => {
      invalidate();
      setNotice({ kind: "ok", text: vars.successText });
      if (editingTenant) {
        setEditingTenant(null);
      }
    },
    onError: (err: any) => setNotice({ kind: "error", text: err?.response?.data?.message || "Update failed." })
  });

  const resetCreateForm = (): void => {
    setName("");
    setSubdomain("");
    setCustomDomain("");
    setPlan("PRO");
    setMaxUsers(25);
    setMaxBranches(3);
    setSelectedModules(["patients", "orders", "samples", "lab_results", "billing"]);
    setFeatureFlags({ analytics: true, refunds: true });
    setAdminName("");
    setAdminEmail("");
    setAdminPassword("Password123!");
    setLabAddress("");
    setNablRegNo("");
    setPhone("");
    setEmail("");
    setSeedClinicalCatalog(true);
    setCreateStep(1);
  };

  const handleCreateSubmit = (e: FormEvent): void => {
    e.preventDefault();
    setNotice(null);
    createMutation.mutate();
  };

  const toggleModule = (tenant: TenantAdminRow, mod: string): void => {
    const set = new Set(tenant.enabledModules);
    if (set.has(mod)) set.delete(mod);
    else set.add(mod);
    patchMutation.mutate({
      id: tenant.id,
      body: { enabledModules: Array.from(set) },
      successText: `Modules updated for ${tenant.name}.`
    });
  };

  const suspend = (tenant: TenantAdminRow): void => {
    if (!window.confirm(`Suspend ${tenant.name}? Its users will be blocked from accessing the system until reactivated.`)) return;
    patchMutation.mutate({ id: tenant.id, body: { suspend: true }, successText: `${tenant.name} suspended.` });
  };

  const activate = (tenant: TenantAdminRow): void => {
    patchMutation.mutate({
      id: tenant.id,
      body: { subscriptionStatus: "ACTIVE" },
      successText: `${tenant.name} subscription reactivated.`
    });
  };

  const openLab = (tenant: TenantAdminRow): void => {
    setTenantId(tenant.id);
    window.location.assign("/");
  };

  const filteredTenants = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tenants.filter((t) => {
      const matchesSearch =
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.subdomain.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q);

      const matchesPlan = planFilter === "ALL" || t.plan === planFilter;
      const isLive = LIVE_STATUSES.has(t.subscriptionStatus);
      const matchesStatus =
        statusFilter === "ALL" ||
        (statusFilter === "ACTIVE" && isLive) ||
        (statusFilter === "SUSPENDED" && !isLive);

      return matchesSearch && matchesPlan && matchesStatus;
    });
  }, [tenants, search, planFilter, statusFilter]);

  const busy = patchMutation.isPending || createMutation.isPending;

  // If a tenant is selected, show the 360° Explorer view!
  if (selectedTenantId) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setSelectedTenantId(null)}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-border bg-card text-xs font-medium text-foreground hover:bg-muted transition-colors"
          >
            ← Back to All Laboratories
          </button>

          {/* Quick Switcher Dropdown */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Select Lab:</span>
            <select
              className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground font-medium focus:ring-2 focus:ring-primary/40"
              value={selectedTenantId}
              onChange={(e) => setSelectedTenantId(e.target.value)}
            >
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.subdomain})
                </option>
              ))}
            </select>
          </div>
        </div>

        <Tenant360View tenantId={selectedTenantId} onClose={() => setSelectedTenantId(null)} />
      </div>
    );
  }

  return (
    <section className="space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
            <Building2 className="h-5 w-5 text-primary" />
            Subscribed Laboratories & Facilities
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Select any lab for a deep 360° telemetry inspection, user management, patient directory, and revenue review.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => void refetch()}
            disabled={isLoading || isRefetching}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-border bg-card text-foreground hover:bg-muted transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefetching ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-primary text-primary-foreground hover:brightness-110 active:scale-95 transition-all shadow-sm"
            onClick={() => setShowCreateModal(true)}
          >
            <Plus className="h-4 w-4" />
            Provision New Lab
          </button>
        </div>
      </div>

      {/* Notice Banner */}
      {notice && (
        <div
          className={`flex items-center justify-between px-4 py-2.5 rounded-xl border text-xs font-medium ${
            notice.kind === "error"
              ? "bg-medical-rose/10 border-medical-rose/25 text-medical-rose"
              : "bg-emerald-500/10 border-emerald-500/25 text-emerald-400"
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="p-1 hover:opacity-75">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xl border border-border bg-card/60">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            className="w-full rounded-lg border border-border bg-background pl-9 pr-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            placeholder="Search lab name, subdomain, ID…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div>
          <select
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            value={planFilter}
            onChange={(e) => setPlanFilter(e.target.value)}
          >
            <option value="ALL">All Subscription Plans</option>
            {PLANS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>

        <div>
          <select
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="ALL">All Account Statuses</option>
            <option value="ACTIVE">Active / Live</option>
            <option value="SUSPENDED">Suspended</option>
          </select>
        </div>
      </div>

      {/* Tenants Table */}
      {isLoading ? (
        <div className="p-8 text-center text-sm text-muted-foreground">
          Loading subscribed laboratories…
        </div>
      ) : listError ? (
        <div className="p-4 rounded-xl border border-medical-rose/25 bg-medical-rose/10 text-medical-rose text-sm flex items-center justify-between">
          <span>Failed to load laboratories.</span>
          <button
            type="button"
            className="px-3 py-1 rounded bg-medical-rose/20 hover:bg-medical-rose/30 text-xs font-medium"
            onClick={() => void refetch()}
          >
            Retry
          </button>
        </div>
      ) : filteredTenants.length === 0 ? (
        <div className="p-8 text-center text-sm text-muted-foreground rounded-xl border border-dashed border-border bg-card/30">
          No laboratories match your search criteria.
        </div>
      ) : (
        <div className="rounded-xl border border-border overflow-hidden bg-card shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 border-b border-border">
                <tr>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider text-muted-foreground">Laboratory Facility</th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider text-muted-foreground">Subdomain</th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider text-muted-foreground">Tier Plan</th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider text-muted-foreground">Status</th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider text-muted-foreground">Limits</th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider text-muted-foreground">Throughput</th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider text-muted-foreground">MRR</th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider text-muted-foreground text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredTenants.map((t) => {
                  const isLive = LIVE_STATUSES.has(t.subscriptionStatus);
                  const isPlatformTenant = t.id === "platform";
                  return (
                    <tr
                      key={t.id}
                      onClick={() => setSelectedTenantId(t.id)}
                      className="hover:bg-muted/30 transition-colors cursor-pointer group"
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold text-foreground flex items-center gap-1.5 group-hover:text-primary transition-colors">
                          <Building2 className="h-3.5 w-3.5 text-primary" />
                          {t.name}
                          {isPlatformTenant && (
                            <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-purple-500/15 text-purple-400 border border-purple-500/30">
                              HQ
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-muted-foreground font-mono mt-0.5">
                          Click to open 360° telemetry
                        </div>
                      </td>

                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        <code className="px-2 py-0.5 rounded bg-muted font-mono text-[11px] text-foreground">
                          {t.subdomain}
                        </code>
                      </td>

                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        <select
                          className="rounded border border-border bg-background px-2 py-1 text-xs text-foreground focus:ring-1 focus:ring-primary/40 font-medium"
                          value={t.plan}
                          disabled={busy || isPlatformTenant}
                          onChange={(e) =>
                            patchMutation.mutate({
                              id: t.id,
                              body: { plan: e.target.value },
                              successText: `${t.name} plan updated to ${e.target.value}.`
                            })
                          }
                        >
                          {PLANS.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${
                            isLive
                              ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                              : "bg-medical-rose/10 text-medical-rose border-medical-rose/30"
                          }`}
                        >
                          {isLive ? <CheckCircle2 className="h-2.5 w-2.5" /> : <PauseCircle className="h-2.5 w-2.5" />}
                          {t.subscriptionStatus}
                        </span>
                      </td>

                      <td className="px-4 py-3">
                        <div className="text-muted-foreground text-[11px]">
                          <span>Users: <strong className="text-foreground">{t.activeUsers}</strong>/{t.maxUsers ?? 10}</span>
                          <span className="block text-[10px]">Branches: {t.maxBranches ?? 1}</span>
                        </div>
                      </td>

                      <td className="px-4 py-3 text-muted-foreground text-[11px]">
                        <span className="font-medium text-foreground">{t.sampleVolumeMonth}</span> samples/mo
                      </td>

                      <td className="px-4 py-3 font-semibold text-foreground font-mono">
                        ${t.mrrUsd}
                      </td>

                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          {/* 360 Telemetry Button */}
                          <button
                            type="button"
                            onClick={() => setSelectedTenantId(t.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-border bg-card text-foreground hover:bg-muted text-xs font-medium transition-colors"
                            title="Inspect 360° telemetry, users, and financials"
                          >
                            Inspect 360°
                          </button>

                          {/* Open Lab Switcher */}
                          <button
                            type="button"
                            onClick={() => openLab(t)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-primary/10 text-primary hover:bg-primary/20 text-xs font-semibold transition-colors"
                            title="Switch into this lab's clinical workspace"
                          >
                            <ExternalLink className="h-3 w-3" />
                            Open
                          </button>

                          {/* Limit settings */}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTenant(t);
                              setEditMaxUsers(t.maxUsers ?? 10);
                              setEditMaxBranches(t.maxBranches ?? 1);
                              setEditFeatureFlags(t.featureFlags ?? {});
                            }}
                            className="p-1 rounded-md border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                            title="Edit quotas & feature flags"
                          >
                            <Sliders className="h-3.5 w-3.5" />
                          </button>

                          {/* Suspend / Reactivate */}
                          {!isPlatformTenant && (
                            isLive ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => suspend(t)}
                                className="p-1 rounded-md border border-medical-rose/30 text-medical-rose hover:bg-medical-rose/10 transition-colors"
                                title="Suspend lab tenant"
                              >
                                <PauseCircle className="h-3.5 w-3.5" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => activate(t)}
                                className="p-1 rounded-md border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10 transition-colors"
                                title="Activate lab subscription"
                              >
                                <PlayCircle className="h-3.5 w-3.5" />
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2.5 bg-muted/20 border-t border-border flex items-center justify-between text-[11px] text-muted-foreground">
            <span>
              Showing {filteredTenants.length} of {tenants.length} laboratories
            </span>
          </div>
        </div>
      )}

      {/* Rich Comprehensive Provisioning Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-5 animate-fade-in my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div>
                <h3 className="text-lg font-bold text-foreground flex items-center gap-2">
                  <Building2 className="h-5 w-5 text-primary" />
                  Provision New Laboratory Tenant
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Complete setup: schema isolation, quotas, administrator account, and clinical catalog
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Stepper Header */}
            <div className="flex items-center gap-2 border-b border-border pb-3 text-xs">
              <button
                type="button"
                onClick={() => setCreateStep(1)}
                className={`flex items-center gap-1.5 font-semibold px-2 py-1 rounded-md ${
                  createStep === 1 ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                1. Lab Profile & Quotas
              </button>
              <span>›</span>
              <button
                type="button"
                onClick={() => setCreateStep(2)}
                className={`flex items-center gap-1.5 font-semibold px-2 py-1 rounded-md ${
                  createStep === 2 ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                2. Modules & Feature Matrix
              </button>
              <span>›</span>
              <button
                type="button"
                onClick={() => setCreateStep(3)}
                className={`flex items-center gap-1.5 font-semibold px-2 py-1 rounded-md ${
                  createStep === 3 ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                3. Admin Account & Catalog
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-4">
              {/* Step 1: Lab Profile & Quotas */}
              {createStep === 1 && (
                <div className="space-y-4 animate-fade-in">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-foreground block mb-1">
                        Laboratory Name *
                      </label>
                      <input
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                        placeholder="e.g. City Central Diagnostics"
                        value={name}
                        onChange={(e) => {
                          setName(e.target.value);
                          if (!subdomain) {
                            setSubdomain(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, ""));
                          }
                        }}
                        minLength={2}
                        required
                      />
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-foreground block mb-1">
                        Subdomain Prefix *
                      </label>
                      <input
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground font-mono focus:outline-none focus:ring-2 focus:ring-primary/40"
                        placeholder="e.g. citycentral"
                        value={subdomain}
                        onChange={(e) => setSubdomain(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                        pattern="[a-z0-9-]+"
                        minLength={2}
                        required
                      />
                      <span className="text-[10px] text-muted-foreground mt-0.5 block">
                        Will be accessible at {subdomain || "yourlab"}.lis.com
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-foreground block mb-1">
                        Subscription Tier
                      </label>
                      <select
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground font-medium focus:ring-2 focus:ring-primary/40"
                        value={plan}
                        onChange={(e) => {
                          const p = e.target.value as TenantAdminRow["plan"];
                          setPlan(p);
                          if (p === "STARTER") {
                            setMaxUsers(10);
                            setMaxBranches(1);
                          } else if (p === "PRO") {
                            setMaxUsers(50);
                            setMaxBranches(5);
                          } else {
                            setMaxUsers(9999);
                            setMaxBranches(99);
                          }
                        }}
                      >
                        <option value="STARTER">Starter ($99/mo)</option>
                        <option value="PRO">Pro ($299/mo)</option>
                        <option value="ENTERPRISE">Enterprise ($799/mo)</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-foreground block mb-1">
                        Max User Limit
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={999999}
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                        value={maxUsers}
                        onChange={(e) => setMaxUsers(Number(e.target.value))}
                        required
                      />
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-foreground block mb-1">
                        Max Branches
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={9999}
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                        value={maxBranches}
                        onChange={(e) => setMaxBranches(Number(e.target.value))}
                        required
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-foreground block mb-1">
                        NABL / Reg No. (Optional)
                      </label>
                      <input
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                        placeholder="e.g. NABL-MC-54321"
                        value={nablRegNo}
                        onChange={(e) => setNablRegNo(e.target.value)}
                      />
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-foreground block mb-1">
                        Contact Phone (Optional)
                      </label>
                      <input
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                        placeholder="+91 98765 43210"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-foreground block mb-1">
                      Lab Facility Header Address (Optional)
                    </label>
                    <input
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                      placeholder="e.g. 45 Healthcare Plaza, Park Street, New Delhi"
                      value={labAddress}
                      onChange={(e) => setLabAddress(e.target.value)}
                    />
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      disabled={!name.trim() || !subdomain.trim()}
                      onClick={() => setCreateStep(2)}
                      className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:brightness-110 disabled:opacity-50"
                    >
                      Next: Modules & Features →
                    </button>
                  </div>
                </div>
              )}

              {/* Step 2: Modules & Features */}
              {createStep === 2 && (
                <div className="space-y-4 animate-fade-in">
                  <div>
                    <label className="text-xs font-semibold text-foreground block mb-2">
                      Enable LIS Functional Modules
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {LIS_MODULES.map((m) => {
                        const checked = selectedModules.includes(m);
                        return (
                          <label
                            key={m}
                            className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                              checked ? "border-primary/40 bg-primary/10 text-foreground" : "border-border bg-card/40 text-muted-foreground"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                if (checked) {
                                  setSelectedModules(selectedModules.filter((x) => x !== m));
                                } else {
                                  setSelectedModules([...selectedModules, m]);
                                }
                              }}
                              className="rounded border-border text-primary focus:ring-primary/40"
                            />
                            <span className="capitalize">{m.replace(/_/g, " ")}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-foreground block mb-2">
                      Enterprise Capabilities & Feature Flags
                    </label>
                    <div className="space-y-2 rounded-xl border border-border p-3 bg-card/40">
                      {FEATURE_FLAGS.map((f) => (
                        <label key={f.key} className="flex items-center gap-2.5 text-xs text-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(featureFlags[f.key])}
                            onChange={(e) =>
                              setFeatureFlags((prev) => ({
                                ...prev,
                                [f.key]: e.target.checked
                              }))
                            }
                            className="rounded border-border text-primary focus:ring-primary/40"
                          />
                          <span>{f.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="flex justify-between pt-2">
                    <button
                      type="button"
                      onClick={() => setCreateStep(1)}
                      className="px-4 py-2 rounded-lg border border-border text-xs text-muted-foreground hover:bg-muted"
                    >
                      ← Back
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreateStep(3)}
                      className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:brightness-110"
                    >
                      Next: Admin Account →
                    </button>
                  </div>
                </div>
              )}

              {/* Step 3: Admin Account & Catalog */}
              {createStep === 3 && (
                <div className="space-y-4 animate-fade-in">
                  <div className="p-4 rounded-xl border border-primary/20 bg-primary/5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                        <UserCheck className="h-4 w-4 text-primary" />
                        Primary Lab Administrator
                      </h4>
                      <button
                        type="button"
                        onClick={() => setAdminPassword(generatePassword())}
                        className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                      >
                        <Wand2 className="h-3 w-3" />
                        Generate Password
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-xs font-medium text-foreground block mb-1">
                          Admin Full Name *
                        </label>
                        <input
                          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                          placeholder="e.g. Dr. Rajesh Sharma"
                          value={adminName}
                          onChange={(e) => setAdminName(e.target.value)}
                          required
                        />
                      </div>

                      <div>
                        <label className="text-xs font-medium text-foreground block mb-1">
                          Admin Login Email *
                        </label>
                        <input
                          type="email"
                          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                          placeholder="e.g. admin@citycentral.com"
                          value={adminEmail}
                          onChange={(e) => setAdminEmail(e.target.value)}
                          required
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-medium text-foreground block mb-1">
                        Admin Initial Password *
                      </label>
                      <div className="relative">
                        <input
                          type={showPassword ? "text" : "password"}
                          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground font-mono focus:outline-none focus:ring-2 focus:ring-primary/40"
                          value={adminPassword}
                          onChange={(e) => setAdminPassword(e.target.value)}
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute right-2.5 top-2 text-muted-foreground hover:text-foreground"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Seed Clinical Catalog Toggle */}
                  <div className="p-4 rounded-xl border border-border bg-card/60 flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-foreground block">
                        Auto-Seed Standard Clinical Test Catalog
                      </span>
                      <span className="text-[11px] text-muted-foreground block mt-0.5">
                        Populates Hematology (CBC), Biochemistry (LFT, Lipid), and reference ranges so lab is immediately usable.
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={seedClinicalCatalog}
                      onChange={(e) => setSeedClinicalCatalog(e.target.checked)}
                      className="rounded border-border text-primary focus:ring-primary/40 h-4 w-4"
                    />
                  </div>

                  <div className="flex justify-between pt-2 border-t border-border">
                    <button
                      type="button"
                      onClick={() => setCreateStep(2)}
                      className="px-4 py-2 rounded-lg border border-border text-xs text-muted-foreground hover:bg-muted"
                    >
                      ← Back
                    </button>
                    <button
                      type="submit"
                      disabled={busy || !adminName || !adminEmail || !adminPassword}
                      className="px-5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:brightness-110 active:scale-95 disabled:opacity-50 shadow-sm"
                    >
                      {createMutation.isPending ? "Provisioning Database & Seeding…" : "Complete Provisioning"}
                    </button>
                  </div>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Quick Edit Quotas & Feature Flags Modal */}
      {editingTenant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4 animate-fade-in">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
                  <Sliders className="h-4 w-4 text-primary" />
                  Resource Limits & Features
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Tenant: <strong className="text-foreground">{editingTenant.name}</strong> ({editingTenant.subdomain})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTenant(null)}
                className="p-1 rounded-lg text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                patchMutation.mutate({
                  id: editingTenant.id,
                  body: {
                    maxUsers: Number(editMaxUsers),
                    maxBranches: Number(editMaxBranches),
                    featureFlags: editFeatureFlags
                  },
                  successText: `Limits & features updated for ${editingTenant.name}.`
                });
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-foreground block mb-1">
                    Max User Accounts
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={999999}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                    value={editMaxUsers}
                    onChange={(e) => setEditMaxUsers(Number(e.target.value))}
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-foreground block mb-1">
                    Max Branches / Centers
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={9999}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                    value={editMaxBranches}
                    onChange={(e) => setEditMaxBranches(Number(e.target.value))}
                    required
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-foreground block mb-2">
                  Feature Flags
                </label>
                <div className="space-y-2 rounded-xl border border-border p-3 bg-muted/20">
                  {FEATURE_FLAGS.map((f) => (
                    <label key={f.key} className="flex items-center gap-2.5 text-xs text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(editFeatureFlags[f.key])}
                        onChange={(e) =>
                          setEditFeatureFlags((prev) => ({
                            ...prev,
                            [f.key]: e.target.checked
                          }))
                        }
                        className="rounded border-border text-primary focus:ring-primary/40"
                      />
                      <span>{f.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setEditingTenant(null)}
                  className="px-3 py-1.5 rounded-lg border border-border text-xs text-muted-foreground hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:brightness-110 disabled:opacity-50"
                >
                  {patchMutation.isPending ? "Saving Changes…" : "Save Limits & Flags"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};
