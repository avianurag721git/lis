import { useEffect, useRef, useState } from "react";
import {
  Building2,
  ChevronDown,
  ExternalLink,
  GitBranch,
  Globe,
  MapPin,
  ShieldCheck,
  Sparkles
} from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { httpClient } from "../../services/http";
import { CHANNEL_VIEWS, ChannelViewId, useTenant } from "../../modules/tenant/tenant.context";
import { useAuth } from "../../modules/auth/auth.context";
import { normalizeRole } from "../../modules/auth/permissions";
import { cn } from "../../lib/utils";

type TenantOption = { id: string; label: string };

export const TenantBranchSwitcher = (): JSX.Element => {
  const { tenantId, config, setTenantId, activeChannel, activeChannelLabel, setActiveChannel } = useTenant();
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const isSuperAdmin = Boolean(user && normalizeRole(user.role) === "SUPER_ADMIN");
  
  // Platform Console Scope: When viewing SaaS Admin, Global Audit Logs, or Background Operations
  const isPlatformScope =
    location.pathname.startsWith("/saas-admin") ||
    location.pathname.startsWith("/superadmin") ||
    location.pathname === "/audit-logs" ||
    location.pathname === "/operations";

  const [open, setOpen] = useState(false);
  const [tenants, setTenants] = useState<TenantOption[]>([]);
  const ref = useRef<HTMLDivElement>(null);

  const currentTenantLabel = tenants.find((t) => t.id === tenantId)?.label.replace(/\s*\([^)]*\)$/, "");
  const labName = config?.brandingName || currentTenantLabel || tenantId || "Laboratory";

  useEffect(() => {
    void httpClient
      .get<{ tenants: TenantOption[] }>("/tenants")
      .then(({ data }) => setTenants(data.tenants ?? []))
      .catch(() => setTenants([]));
  }, []);

  useEffect(() => {
    const onDoc = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const handleChannelSelect = (channel: ChannelViewId): void => {
    setActiveChannel(channel);
    setOpen(false);
  };

  const handleSwitchTenant = (nextTenantId: string, redirectToWorkspace = false): void => {
    setTenantId(nextTenantId);
    setOpen(false);
    if (redirectToWorkspace) {
      navigate("/orders");
    }
    window.location.reload();
  };

  const handleInspectTenant = (targetTenantId: string): void => {
    setOpen(false);
    navigate(`/superadmin?tab=tenants&tenantId=${targetTenantId}`);
  };

  return (
    <div ref={ref} className="relative border-b border-slate-200 px-3 py-3 dark:border-slate-800">
      {/* Scope Trigger Button */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left transition-colors",
          "hover:bg-slate-100 dark:hover:bg-slate-800/80",
          open && "bg-slate-100 dark:bg-slate-800/80"
        )}
        aria-expanded={open}
        aria-haspopup="listbox"
      >
        {isPlatformScope ? (
          <>
            <div
              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white shadow-sm"
              style={{ background: "linear-gradient(135deg, #0284c7, #4f46e5)" }}
            >
              <Globe size={16} aria-hidden />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="truncate text-sm font-semibold leading-tight text-slate-900 dark:text-slate-100">
                  LIS Platform Console
                </p>
              </div>
              <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] font-medium text-cyan-600 dark:text-cyan-400">
                <ShieldCheck size={11} aria-hidden />
                Global SaaS Master
                <ChevronDown size={12} className={cn("ml-auto shrink-0 text-slate-400 transition-transform", open && "rotate-180")} />
              </p>
            </div>
          </>
        ) : (
          <>
            <div
              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white shadow-sm"
              style={{ background: "linear-gradient(135deg, var(--primary-color, #0284c7), var(--secondary-color, #6366f1))" }}
            >
              <Building2 size={16} aria-hidden />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold leading-tight text-slate-900 dark:text-slate-100">
                {labName}
              </p>
              <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-slate-500 dark:text-slate-400">
                <GitBranch size={11} aria-hidden />
                {activeChannelLabel}
                <ChevronDown size={12} className={cn("ml-auto shrink-0 transition-transform", open && "rotate-180")} />
              </p>
            </div>
          </>
        )}
      </button>

      {/* Scope Dropdown Menu */}
      {open ? (
        <div
          className={cn(
            "absolute left-3 right-3 top-[calc(100%-4px)] z-50 overflow-hidden rounded-xl border",
            "border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900",
            "animate-in fade-in zoom-in-95 duration-100"
          )}
          role="listbox"
        >
          {isPlatformScope ? (
            /* PLATFORM CONSOLE SCOPE: No dummy branches, pure tenant & global navigation */
            <div>
              <div className="border-b border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Platform Control Plane
                </p>
              </div>

              <div className="p-1">
                <button
                  type="button"
                  className={cn(
                    "flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium transition-colors",
                    "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800",
                    (location.pathname === "/saas-admin" || location.pathname === "/superadmin") &&
                      !location.search.includes("tenantId") &&
                      "bg-cyan-50 font-semibold text-cyan-700 dark:bg-cyan-950/40 dark:text-cyan-300"
                  )}
                  onClick={() => {
                    navigate("/superadmin");
                    setOpen(false);
                  }}
                >
                  <span className="flex items-center gap-2">
                    <Globe size={13} className="text-cyan-600 dark:text-cyan-400" />
                    All Subscribed Labs (Global View)
                  </span>
                  <span className="rounded-full bg-cyan-100 px-1.5 py-0.5 text-[9px] font-bold text-cyan-700 dark:bg-cyan-900/60 dark:text-cyan-300">
                    MASTER
                  </span>
                </button>
              </div>

              <div className="border-t border-slate-100 px-3 py-1.5 dark:border-slate-800">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Subscribed Labs ({tenants.length})
                </p>
              </div>

              <ul className="max-h-56 overflow-y-auto py-1 px-1">
                {tenants.map((t) => (
                  <li key={t.id} className="mb-1">
                    <div className="flex items-center justify-between rounded-lg px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/60">
                      <div className="min-w-0 pr-2">
                        <p className="truncate text-xs font-medium text-slate-800 dark:text-slate-200">
                          {t.label.replace(/\s*\([^)]*\)$/, "")}
                        </p>
                        <p className="truncate text-[10px] text-slate-400 font-mono">
                          {t.id}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleInspectTenant(t.id)}
                          title="Inspect Tenant 360°"
                          className="rounded px-2 py-1 text-[10px] font-medium text-cyan-700 bg-cyan-50 hover:bg-cyan-100 dark:text-cyan-300 dark:bg-cyan-950/60 dark:hover:bg-cyan-900/60 transition-colors"
                        >
                          360°
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSwitchTenant(t.id, true)}
                          title="Switch into Lab Workspace"
                          className="rounded p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-700 transition-colors"
                        >
                          <ExternalLink size={12} />
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            /* LAB WORKSPACE SCOPE: Real clinical collection branches and lab switching */
            <div>
              <div className="border-b border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Dashboard view: collection channel
                </p>
              </div>

              <ul className="max-h-48 overflow-y-auto py-1">
                {CHANNEL_VIEWS.map((branch) => (
                  <li key={branch.id}>
                    <button
                      type="button"
                      className={cn(
                        "flex w-full items-start gap-2 px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors",
                        activeChannel === branch.id && "bg-cyan-50 font-medium text-cyan-700 dark:bg-cyan-950/40 dark:text-cyan-300"
                      )}
                      onClick={() => handleChannelSelect(branch.id)}
                    >
                      <MapPin size={13} className="shrink-0 mt-0.5 opacity-60" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium">{branch.label}</span>
                          {activeChannel === branch.id && (
                            <span className="rounded-full bg-cyan-600/10 px-1.5 text-[9px] font-bold text-cyan-600 dark:text-cyan-400">
                              ACTIVE
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-400 truncate mt-0.5">
                          {branch.description}
                        </p>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>

              {isSuperAdmin && (
                <>
                  <div className="border-t border-slate-100 px-3 py-2 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/20">
                    <button
                      type="button"
                      onClick={() => {
                        navigate("/saas-admin");
                        setOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs font-semibold text-primary hover:bg-primary/10 transition-colors"
                    >
                      <span className="flex items-center gap-1.5">
                        <ShieldCheck size={13} />
                        Return to SaaS Admin
                      </span>
                      <span className="text-[10px] text-muted-foreground">Console →</span>
                    </button>
                  </div>

                  {tenants.length > 1 && (
                    <>
                      <div className="border-t border-slate-100 px-3 py-1.5 dark:border-slate-800">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Switch Laboratory
                        </p>
                      </div>
                      <ul className="max-h-36 overflow-y-auto py-1">
                        {tenants.map((t) => (
                          <li key={t.id}>
                            <button
                              type="button"
                              className={cn(
                                "flex w-full items-center gap-2 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800",
                                tenantId === t.id && "bg-cyan-50 font-medium text-cyan-700 dark:bg-cyan-950/40 dark:text-cyan-300"
                              )}
                              onClick={() => handleSwitchTenant(t.id)}
                            >
                              <Building2 size={13} className="shrink-0 opacity-60" />
                              <span className="truncate">{t.label}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};
