import { FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  DollarSign,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  FileText,
  FlaskConical,
  KeyRound,
  Layers,
  Mail,
  PauseCircle,
  Phone,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Server,
  Settings,
  Shield,
  Sliders,
  Sparkles,
  TestTubes,
  UserCheck,
  UserPlus,
  Users,
  X
} from "lucide-react";
import { useTenant } from "../../modules/tenant/tenant.context";
import { saasAdminApi, TenantDetailsData } from "./saasAdmin.service";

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
  { key: "refunds", label: "Payment Refunds & Credit Notes" },
  { key: "operations_console", label: "Automated Operations Console" },
  { key: "advanced_audit", label: "Immutable Advanced Audit Trail" },
  { key: "api_bulk", label: "Bulk Integration & HL7 API" }
];

const ROLE_OPTIONS = [
  "LAB_MANAGER",
  "PATHOLOGIST",
  "TECHNICIAN",
  "PHLEBOTOMIST",
  "RECEPTIONIST",
  "BILLING_CLERK",
  "B2B_FRANCHISEE"
];

type Props = {
  tenantId: string;
  onClose?: () => void;
};

export const Tenant360View = ({ tenantId, onClose }: Props): JSX.Element => {
  const queryClient = useQueryClient();
  const { setTenantId } = useTenant();

  const [activeTab, setActiveTab] = useState<"overview" | "users" | "patients" | "orders" | "financials">("overview");

  // User creation modal
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [newUserName, setNewUserName] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("Password123!");
  const [newUserRole, setNewUserRole] = useState("LAB_MANAGER");
  const [showPassword, setShowPassword] = useState(false);

  // Edit limits state
  const [editMaxUsers, setEditMaxUsers] = useState<number | null>(null);
  const [editMaxBranches, setEditMaxBranches] = useState<number | null>(null);

  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const {
    data: details,
    isLoading,
    isRefetching,
    error,
    refetch
  } = useQuery({
    queryKey: ["saas-tenant-details", tenantId],
    queryFn: () => saasAdminApi.getTenantDetails(tenantId),
    enabled: Boolean(tenantId)
  });

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ["saas-tenant-details", tenantId] });
    void queryClient.invalidateQueries({ queryKey: ["saas-tenants"] });
    void queryClient.invalidateQueries({ queryKey: ["saas-overview"] });
    void queryClient.invalidateQueries({ queryKey: ["saas-users"] });
  };

  const patchMutation = useMutation({
    mutationFn: ({ body }: { body: Record<string, unknown>; text: string }) =>
      saasAdminApi.updateTenant(tenantId, body),
    onSuccess: (_data, vars) => {
      invalidate();
      setNotice({ kind: "ok", text: vars.text });
    },
    onError: () => setNotice({ kind: "error", text: "Update failed. Please retry." })
  });

  const addUserMutation = useMutation({
    mutationFn: () =>
      saasAdminApi.addTenantUser(tenantId, {
        name: newUserName.trim(),
        email: newUserEmail.trim(),
        password: newUserPassword,
        role: newUserRole
      }),
    onSuccess: (u) => {
      invalidate();
      setNotice({ kind: "ok", text: `User ${u.name} (${u.role}) successfully created in this lab.` });
      setShowAddUserModal(false);
      setNewUserName("");
      setNewUserEmail("");
      setNewUserPassword("Password123!");
    },
    onError: () => setNotice({ kind: "error", text: "Failed to create user. Email may already exist." })
  });

  const handleAddUser = (e: FormEvent): void => {
    e.preventDefault();
    setNotice(null);
    addUserMutation.mutate();
  };

  const toggleModule = (mod: string): void => {
    if (!details) return;
    const current = new Set(details.tenant.enabledModules);
    if (current.has(mod)) current.delete(mod);
    else current.add(mod);
    patchMutation.mutate({
      body: { enabledModules: Array.from(current) },
      text: `Enabled modules updated.`
    });
  };

  const toggleFeatureFlag = (key: string): void => {
    if (!details) return;
    const current = { ...(details.tenant.featureFlags ?? {}) };
    current[key] = !current[key];
    patchMutation.mutate({
      body: { featureFlags: current },
      text: `Feature flag ${key} updated.`
    });
  };

  const saveQuotas = (e: FormEvent): void => {
    e.preventDefault();
    if (!details) return;
    patchMutation.mutate({
      body: {
        maxUsers: editMaxUsers !== null ? editMaxUsers : details.tenant.maxUsers,
        maxBranches: editMaxBranches !== null ? editMaxBranches : details.tenant.maxBranches
      },
      text: `Resource quotas updated.`
    });
  };

  const openLabWorkspace = (): void => {
    setTenantId(tenantId);
    window.location.assign("/");
  };

  const isLive = details?.tenant.subscriptionStatus === "ACTIVE" || details?.tenant.subscriptionStatus === "TRIALING";

  if (isLoading) {
    return (
      <div className="rounded-2xl border border-border bg-card p-12 text-center text-sm text-muted-foreground shadow-sm">
        <RefreshCw className="h-6 w-6 animate-spin mx-auto text-primary mb-2" />
        Loading complete 360° telemetry for tenant…
      </div>
    );
  }

  if (error || !details) {
    return (
      <div className="rounded-2xl border border-medical-rose/25 bg-medical-rose/10 p-6 text-medical-rose shadow-sm flex items-center justify-between">
        <span>Could not load tenant details. Check tenant ID or backend logs.</span>
        {onClose && (
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg border border-medical-rose/30 text-xs">
            Back to List
          </button>
        )}
      </div>
    );
  }

  const { tenant, subscription, users, patients, orders, financials } = details;

  return (
    <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden space-y-4 animate-fade-in">
      {/* Top Header Banner */}
      <div className="bg-gradient-to-r from-primary/10 via-background to-background p-6 border-b border-border">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-primary text-primary-foreground">
                <Building2 className="h-3 w-3" />
                {tenant.plan}
              </span>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                  isLive
                    ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                    : "bg-medical-rose/10 text-medical-rose border-medical-rose/30"
                }`}
              >
                {isLive ? <CheckCircle2 className="h-3 w-3" /> : <PauseCircle className="h-3 w-3" />}
                {tenant.subscriptionStatus}
              </span>
              <span className="text-xs text-muted-foreground font-mono">
                Subdomain: <strong>{tenant.subdomain}</strong>
              </span>
              <span className="text-xs text-muted-foreground font-mono">
                ID: {tenant.id}
              </span>
            </div>

            <h2 className="text-xl font-bold text-foreground tracking-tight flex items-center gap-2">
              {tenant.name}
            </h2>
            <p className="text-xs text-muted-foreground">
              {(tenant.branding as any)?.labHeaderAddress || "Full clinical laboratory instance"}
            </p>
          </div>

          <div className="flex items-center gap-2 self-start md:self-auto flex-wrap">
            <button
              type="button"
              onClick={() => void refetch()}
              disabled={isRefetching}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-border bg-card hover:bg-muted text-foreground transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefetching ? "animate-spin" : ""}`} />
              Refresh
            </button>

            <button
              type="button"
              onClick={openLabWorkspace}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-primary text-primary-foreground hover:brightness-110 active:scale-95 shadow-sm transition-all"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Switch into Lab Workspace
            </button>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl border border-border hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                title="Close 360 View"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Notice alert */}
        {notice && (
          <div
            className={`mt-4 px-4 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between ${
              notice.kind === "error"
                ? "bg-medical-rose/10 border-medical-rose/30 text-medical-rose"
                : "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
            }`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} className="p-1 hover:opacity-75">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Quick Stat Highlights */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5">
          <div className="p-3 rounded-xl border border-border/80 bg-background/60">
            <span className="text-[11px] text-muted-foreground block font-medium">Active Users</span>
            <span className="text-lg font-bold text-foreground mt-0.5 block">
              {users.length} <span className="text-xs font-normal text-muted-foreground">/ {tenant.maxUsers ?? 10} limit</span>
            </span>
          </div>

          <div className="p-3 rounded-xl border border-border/80 bg-background/60">
            <span className="text-[11px] text-muted-foreground block font-medium">Patients Registered</span>
            <span className="text-lg font-bold text-foreground mt-0.5 block">
              {patients.length}
            </span>
          </div>

          <div className="p-3 rounded-xl border border-border/80 bg-background/60">
            <span className="text-[11px] text-muted-foreground block font-medium">Orders Placed</span>
            <span className="text-lg font-bold text-foreground mt-0.5 block">
              {orders.length}
            </span>
          </div>

          <div className="p-3 rounded-xl border border-border/80 bg-background/60">
            <span className="text-[11px] text-muted-foreground block font-medium">Monthly Revenue</span>
            <span className="text-lg font-bold text-emerald-400 mt-0.5 block font-mono">
              ${tenant.mrrUsd}
            </span>
          </div>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="px-6 border-b border-border flex items-center gap-2 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab("overview")}
          className={`py-3 px-3 text-xs font-semibold border-b-2 transition-all flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === "overview"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <Settings className="h-4 w-4" />
          Quotas & Configuration
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("users")}
          className={`py-3 px-3 text-xs font-semibold border-b-2 transition-all flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === "users"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <Users className="h-4 w-4" />
          Lab Users ({users.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("patients")}
          className={`py-3 px-3 text-xs font-semibold border-b-2 transition-all flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === "patients"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <FileText className="h-4 w-4" />
          Patients Directory ({patients.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("orders")}
          className={`py-3 px-3 text-xs font-semibold border-b-2 transition-all flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === "orders"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <FileCheck2 className="h-4 w-4" />
          Orders & Requisitions ({orders.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("financials")}
          className={`py-3 px-3 text-xs font-semibold border-b-2 transition-all flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === "financials"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <CreditCard className="h-4 w-4" />
          Financials & Billing
        </button>
      </div>

      {/* Tab 1: Overview & Quotas */}
      {activeTab === "overview" && (
        <div className="p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Resource Limits Editor */}
            <form onSubmit={saveQuotas} className="rounded-xl border border-border p-5 bg-card/60 space-y-4">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Sliders className="h-4 w-4 text-primary" />
                Resource Limits & Branch Allocation
              </h3>
              <p className="text-xs text-muted-foreground">
                Set hard maximum caps on staff logins and branch locations for this lab.
              </p>

              <div className="grid grid-cols-2 gap-4 pt-1">
                <div>
                  <label className="text-xs font-medium text-foreground block mb-1">
                    Max User Limit
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={999999}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                    value={editMaxUsers !== null ? editMaxUsers : (tenant.maxUsers ?? 10)}
                    onChange={(e) => setEditMaxUsers(Number(e.target.value))}
                    required
                  />
                  <span className="text-[11px] text-muted-foreground mt-1 block">
                    Currently using {users.length} accounts
                  </span>
                </div>

                <div>
                  <label className="text-xs font-medium text-foreground block mb-1">
                    Max Branches
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={9999}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                    value={editMaxBranches !== null ? editMaxBranches : (tenant.maxBranches ?? 1)}
                    onChange={(e) => setEditMaxBranches(Number(e.target.value))}
                    required
                  />
                  <span className="text-[11px] text-muted-foreground mt-1 block">
                    Collection centers & branches
                  </span>
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={patchMutation.isPending}
                  className="px-4 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:brightness-110 disabled:opacity-50"
                >
                  {patchMutation.isPending ? "Saving Quotas…" : "Update Quotas"}
                </button>
              </div>
            </form>

            {/* Feature Flags Toggle */}
            <div className="rounded-xl border border-border p-5 bg-card/60 space-y-4">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" />
                Enterprise Feature Flags
              </h3>
              <p className="text-xs text-muted-foreground">
                Instantly turn specialized capabilities on or off for this facility.
              </p>

              <div className="space-y-2 pt-1">
                {FEATURE_FLAGS.map((f) => {
                  const isEnabled = Boolean(tenant.featureFlags?.[f.key]);
                  return (
                    <div
                      key={f.key}
                      onClick={() => toggleFeatureFlag(f.key)}
                      className="flex items-center justify-between p-2.5 rounded-lg border border-border/70 hover:bg-muted/40 cursor-pointer transition-colors"
                    >
                      <span className="text-xs font-medium text-foreground">{f.label}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          isEnabled
                            ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {isEnabled ? "ENABLED" : "DISABLED"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Enabled Modules Matrix */}
          <div className="rounded-xl border border-border p-5 bg-card/60 space-y-4">
            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Layers className="h-4 w-4 text-primary" />
              Active LIS Clinical & Operational Modules
            </h3>
            <p className="text-xs text-muted-foreground">
              Click any module to toggle access for this lab's staff.
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
              {LIS_MODULES.map((mod) => {
                const isActive = tenant.enabledModules.includes(mod);
                return (
                  <button
                    key={mod}
                    type="button"
                    onClick={() => toggleModule(mod)}
                    disabled={patchMutation.isPending}
                    className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between h-20 ${
                      isActive
                        ? "border-primary/40 bg-primary/10 text-foreground"
                        : "border-border bg-card/30 text-muted-foreground hover:border-border/80"
                    }`}
                  >
                    <span className="text-xs font-bold capitalize">{mod.replace(/_/g, " ")}</span>
                    <span
                      className={`text-[10px] font-semibold self-start px-1.5 py-0.2 rounded ${
                        isActive ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {isActive ? "Active" : "Disabled"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Lab Users */}
      {activeTab === "users" && (
        <div className="p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Lab User Accounts ({users.length})
              </h3>
              <p className="text-xs text-muted-foreground">
                Staff registered directly under this lab instance
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowAddUserModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:brightness-110 active:scale-95 transition-all shadow-sm self-start sm:self-auto"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Add User to This Lab
            </button>
          </div>

          <div className="rounded-xl border border-border overflow-hidden bg-card">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 border-b border-border">
                <tr>
                  <th className="px-4 py-3 font-semibold uppercase text-muted-foreground">User</th>
                  <th className="px-4 py-3 font-semibold uppercase text-muted-foreground">Email</th>
                  <th className="px-4 py-3 font-semibold uppercase text-muted-foreground">Role</th>
                  <th className="px-4 py-3 font-semibold uppercase text-muted-foreground">Registered Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {users.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground text-xs">
                      No user accounts found for this lab. Click "Add User to This Lab" to create one.
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.id} className="hover:bg-muted/20 transition-colors">
                      <td className="px-4 py-3 font-medium text-foreground flex items-center gap-2">
                        <div className="h-7 w-7 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-xs uppercase">
                          {u.name.charAt(0) || "U"}
                        </div>
                        <div>
                          <span>{u.name}</span>
                          <span className="block text-[10px] text-muted-foreground font-mono">{u.id.slice(0, 8)}…</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground font-mono">{u.email}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-primary/10 text-primary border border-primary/20">
                          {u.role}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Patients Directory */}
      {activeTab === "patients" && (
        <div className="p-6 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Patient Registry ({patients.length})
            </h3>
            <p className="text-xs text-muted-foreground">
              Patients registered within this laboratory's medical record scope
            </p>
          </div>

          <div className="rounded-xl border border-border overflow-hidden bg-card">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 border-b border-border">
                <tr>
                  <th className="px-4 py-3 font-semibold uppercase text-muted-foreground">MRN / UHID</th>
                  <th className="px-4 py-3 font-semibold uppercase text-muted-foreground">Patient Name</th>
                  <th className="px-4 py-3 font-semibold uppercase text-muted-foreground">Phone</th>
                  <th className="px-4 py-3 font-semibold uppercase text-muted-foreground">Gender</th>
                  <th className="px-4 py-3 font-semibold uppercase text-muted-foreground">Registered</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {patients.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground text-xs">
                      No patient records registered yet in this facility.
                    </td>
                  </tr>
                ) : (
                  patients.map((p) => (
                    <tr key={p.id} className="hover:bg-muted/20 transition-colors">
                      <td className="px-4 py-3 font-mono font-medium text-primary">
                        {p.mrn}
                      </td>
                      <td className="px-4 py-3 font-medium text-foreground">{p.name}</td>
                      <td className="px-4 py-3 text-muted-foreground font-mono">{p.phone || "—"}</td>
                      <td className="px-4 py-3 text-muted-foreground capitalize">{p.gender || "—"}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {p.createdAt ? new Date(p.createdAt).toLocaleDateString() : "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: Orders & Requisitions */}
      {activeTab === "orders" && (
        <div className="p-6 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Test Orders & Requisitions ({orders.length})
            </h3>
            <p className="text-xs text-muted-foreground">
              Diagnostic orders processed by this lab facility
            </p>
          </div>

          <div className="rounded-xl border border-border overflow-hidden bg-card">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 border-b border-border">
                <tr>
                  <th className="px-4 py-3 font-semibold uppercase text-muted-foreground">Order #</th>
                  <th className="px-4 py-3 font-semibold uppercase text-muted-foreground">Patient</th>
                  <th className="px-4 py-3 font-semibold uppercase text-muted-foreground">Status</th>
                  <th className="px-4 py-3 font-semibold uppercase text-muted-foreground">Total</th>
                  <th className="px-4 py-3 font-semibold uppercase text-muted-foreground">Payment</th>
                  <th className="px-4 py-3 font-semibold uppercase text-muted-foreground">Order Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {orders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground text-xs">
                      No clinical test orders created yet in this lab.
                    </td>
                  </tr>
                ) : (
                  orders.map((o) => (
                    <tr key={o.id} className="hover:bg-muted/20 transition-colors">
                      <td className="px-4 py-3 font-mono font-semibold text-foreground">
                        {o.orderNumber}
                      </td>
                      <td className="px-4 py-3 font-medium text-foreground">{o.patientName}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-muted text-foreground border border-border">
                          {o.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-semibold text-foreground font-mono">
                        ${o.totalAmount.toFixed(2)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            o.paymentStatus === "PAID"
                              ? "bg-emerald-500/10 text-emerald-400"
                              : "bg-amber-500/10 text-amber-400"
                          }`}
                        >
                          {o.paymentStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {o.createdAt ? new Date(o.createdAt).toLocaleDateString() : "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 5: Financials & Billing */}
      {activeTab === "financials" && (
        <div className="p-6 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl border border-border bg-card/60">
              <span className="text-xs text-muted-foreground font-medium block">Total Invoiced to Patients</span>
              <span className="text-2xl font-bold text-foreground mt-1 block font-mono">
                ${financials.totalInvoiced.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[11px] text-muted-foreground mt-1 block">
                Across {financials.invoiceCount} generated invoices
              </span>
            </div>

            <div className="p-4 rounded-xl border border-border bg-card/60">
              <span className="text-xs text-muted-foreground font-medium block">Total Payments Collected</span>
              <span className="text-2xl font-bold text-emerald-400 mt-1 block font-mono">
                ${financials.totalCollected.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[11px] text-muted-foreground mt-1 block">
                Received via cash/card/UPI
              </span>
            </div>

            <div className="p-4 rounded-xl border border-border bg-card/60">
              <span className="text-xs text-muted-foreground font-medium block">Outstanding Balance</span>
              <span className="text-2xl font-bold text-amber-400 mt-1 block font-mono">
                ${financials.totalPending.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[11px] text-muted-foreground mt-1 block">
                Unsettled receivables
              </span>
            </div>
          </div>

          {subscription && (
            <div className="rounded-xl border border-border p-5 bg-card/60 space-y-3">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-primary" />
                SaaS Subscription Agreement
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs pt-1">
                <div>
                  <span className="text-muted-foreground block">Plan Tier</span>
                  <span className="font-semibold text-foreground mt-0.5 block">{subscription.plan}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Status</span>
                  <span className="font-semibold text-emerald-400 mt-0.5 block">{subscription.status}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Period Start</span>
                  <span className="text-foreground mt-0.5 block font-mono">
                    {new Date(subscription.currentPeriodStart).toLocaleDateString()}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Renewal Date</span>
                  <span className="text-foreground mt-0.5 block font-mono">
                    {new Date(subscription.currentPeriodEnd).toLocaleDateString()}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal: Add User to Lab */}
      {showAddUserModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4 animate-fade-in">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                  <UserPlus className="h-4 w-4 text-primary" />
                  Add User to {tenant.name}
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Directly provision staff account inside this lab
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddUserModal(false)}
                className="p-1 rounded-lg text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddUser} className="space-y-3">
              <div>
                <label className="text-xs font-medium text-foreground block mb-1">
                  Full Name
                </label>
                <input
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  placeholder="e.g. Dr. Jane Smith"
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="text-xs font-medium text-foreground block mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  placeholder="e.g. janesmith@lab.com"
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="text-xs font-medium text-foreground block mb-1">
                  Role & Responsibilities
                </label>
                <select
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 font-medium"
                  value={newUserRole}
                  onChange={(e) => setNewUserRole(e.target.value)}
                >
                  {ROLE_OPTIONS.map((r) => (
                    <option key={r} value={r}>
                      {r.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-medium text-foreground block mb-1">
                  Temporary Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                    value={newUserPassword}
                    onChange={(e) => setNewUserPassword(e.target.value)}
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

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setShowAddUserModal(false)}
                  className="px-3 py-1.5 rounded-lg border border-border text-xs text-muted-foreground hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addUserMutation.isPending}
                  className="px-4 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:brightness-110 disabled:opacity-50"
                >
                  {addUserMutation.isPending ? "Creating Account…" : "Create User Account"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

