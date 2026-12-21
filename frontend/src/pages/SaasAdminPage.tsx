import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Activity,
  Building2,
  CreditCard,
  LayoutDashboard,
  PlusCircle,
  Shield,
  Users
} from "lucide-react";
import { SaasAdminDashboard } from "../features/saas-admin/SaasAdminDashboard";
import { TenantManagementTable } from "../features/saas-admin/TenantManagementTable";
import { SubscriptionsOverview } from "../features/saas-admin/SubscriptionsOverview";
import { GlobalUsersTable } from "../features/saas-admin/GlobalUsersTable";
import { SystemHealthPanel } from "../features/saas-admin/SystemHealthPanel";
import { OnboardingWizard } from "../features/saas-admin/OnboardingWizard";

type TabId = "overview" | "tenants" | "subscriptions" | "users" | "health" | "onboard";

const TABS: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "overview", label: "Command Center", icon: LayoutDashboard },
  { id: "tenants", label: "Tenant 360° & Labs", icon: Building2 },
  { id: "subscriptions", label: "Subscriptions & MRR", icon: CreditCard },
  { id: "users", label: "Global Users", icon: Users },
  { id: "health", label: "System Health & Ops", icon: Activity },
  { id: "onboard", label: "Onboard Laboratory", icon: PlusCircle }
];

export const SaasAdminPage = (): JSX.Element => {
  const [searchParams, setSearchParams] = useSearchParams();
  const currentTab = (searchParams.get("tab") as TabId) || "overview";

  const activeTab: TabId = TABS.some((t) => t.id === currentTab) ? currentTab : "overview";

  const handleTabChange = (tab: TabId, tenantId?: string): void => {
    if (tenantId) {
      setSearchParams({ tab, tenantId });
    } else {
      setSearchParams({ tab });
    }
  };

  return (
    <div className="page-shell space-y-6">
      {/* Platform Breadcrumb Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-border">
        <div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
            <span className="flex items-center gap-1 font-semibold text-primary">
              <Shield className="h-3.5 w-3.5" />
              SaaS Administration
            </span>
            <span>/</span>
            <span className="capitalize">{activeTab}</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
            SaaS Platform Command Center
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Full control over multi-tenant pathology networks, enterprise subscriptions, global access controls, and system health.
          </p>
        </div>
      </div>

      {/* Navigation Tabs Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-border pb-2 pt-1 scrollbar-none">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabChange(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
                isActive
                  ? "bg-primary text-primary-foreground shadow-sm shadow-primary/20"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab Panels */}
      <div className="pt-2">
        {activeTab === "overview" && (
          <SaasAdminDashboard onNavigateTab={(tab, tenantId) => handleTabChange(tab as TabId, tenantId)} />
        )}
        {activeTab === "tenants" && <TenantManagementTable />}
        {activeTab === "subscriptions" && <SubscriptionsOverview />}
        {activeTab === "users" && <GlobalUsersTable />}
        {activeTab === "health" && <SystemHealthPanel />}
        {activeTab === "onboard" && (
          <div className="max-w-2xl mx-auto py-4">
            <div className="text-center mb-6">
              <h2 className="text-lg font-bold text-foreground">Provision New Laboratory Facility</h2>
              <p className="text-xs text-muted-foreground mt-1">
                4-step onboarding wizard to set up schema isolation, administrator credentials, and branding.
              </p>
            </div>
            <OnboardingWizard />
          </div>
        )}
      </div>
    </div>
  );
};
