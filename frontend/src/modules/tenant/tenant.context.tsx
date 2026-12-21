import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { httpClient } from "../../services/http";
import { env } from "../../utils/env";
import { useAuth } from "../auth/auth.context";
import { normalizeRole } from "../auth/permissions";
import { tenantService } from "./tenant.service";
import {
  FeatureKey,
  PublicTenantBranding,
  TenantBootstrapResponse,
  TenantBranding,
  TenantConfig,
  TenantSaas,
  applyBrandingCssVars,
  defaultBranding,
  parseReportLayout,
  resolveSubdomain
} from "./tenant.types";

export type LabBranch = {
  id: string;
  label: string;
  type: "ALL" | "WALK_IN" | "HOME_COLLECTION" | "B2B_FRANCHISEE";
  description: string;
};

export const LAB_BRANCHES: LabBranch[] = [
  { id: "all", label: "All Branches", type: "ALL", description: "Consolidated lab operations" },
  { id: "main", label: "Main Central Lab", type: "WALK_IN", description: "Reference lab & walk-in counter" },
  { id: "satellite", label: "Satellite Lab", type: "HOME_COLLECTION", description: "Phlebotomy & home collection" },
  { id: "b2b-hub", label: "B2B Collection Hub", type: "B2B_FRANCHISEE", description: "Franchisees & hospital partners" }
];

export const BRANCH_STORAGE_KEY = "diaglab_active_branch";

type TenantContextValue = {
  tenantId: string | null;
  config: TenantConfig | null;
  saas: TenantSaas | null;
  branding: TenantBranding;
  activeBranch: string;
  activeBranchLabel: string;
  setActiveBranch: (branchId: string) => void;
  hasFeature: (key: FeatureKey) => boolean;
  hasModule: (module: string) => boolean;
  setTenantId: (tenantId: string) => void;
  refreshConfig: () => Promise<void>;
};

const TenantContext = createContext<TenantContextValue | undefined>(undefined);

type Props = { children: React.ReactNode };

export const TenantProvider = ({ children }: Props): JSX.Element => {
  const { isAuthenticated, user } = useAuth();
  const [tenantId, setTenantIdState] = useState<string | null>(tenantService.getTenantId());
  const [activeBranch, setActiveBranchState] = useState<string>(() => {
    try {
      return localStorage.getItem(BRANCH_STORAGE_KEY) ?? "all";
    } catch {
      return "all";
    }
  });

  const setActiveBranch = useCallback((branchId: string) => {
    setActiveBranchState(branchId);
    try {
      localStorage.setItem(BRANCH_STORAGE_KEY, branchId);
      window.dispatchEvent(new CustomEvent("diaglab:branch_changed", { detail: { branchId } }));
    } catch {
      /* ignore */
    }
  }, []);

  const activeBranchLabel = useMemo(() => {
    return LAB_BRANCHES.find((b) => b.id === activeBranch)?.label ?? "All Branches";
  }, [activeBranch]);

  // Lab users belong to exactly one tenant; undo any stale switch so headers match their token.
  useEffect(() => {
    if (!user?.tenantId || normalizeRole(user.role) === "SUPER_ADMIN") return;
    if (tenantService.getTenantId() !== user.tenantId) {
      tenantService.setTenantId(user.tenantId);
      setTenantIdState(user.tenantId);
    }
  }, [user]);

  const [config, setConfig] = useState<TenantConfig | null>(null);
  const [saas, setSaas] = useState<TenantSaas | null>(null);
  const [publicBranding, setPublicBranding] = useState<TenantBranding | null>(null);

  const loadPublicBranding = useCallback(async (): Promise<void> => {
    const sub = resolveSubdomain();
    if (!sub) return;
    try {
      const { data } = await axios.get<PublicTenantBranding>(`${env.apiUrl}/saas-admin/branding/${sub}`);
      setPublicBranding(data.branding);
      if (data.tenantId && !tenantService.getTenantId()) {
        tenantService.setTenantId(data.tenantId);
        setTenantIdState(data.tenantId);
      }
    } catch {
      /* subdomain not mapped — use defaults */
    }
  }, []);

  const refreshConfig = useCallback(async (): Promise<void> => {
    if (!tenantId || !isAuthenticated) {
      if (publicBranding) {
        applyBrandingCssVars(publicBranding);
      }
      return;
    }
    const { data } = await httpClient.get<TenantBootstrapResponse>("/tenants/config");
    setConfig(data.configuration);
    setSaas(data.saas);
    const branding = data.configuration.branding ?? publicBranding ?? defaultBranding();
    applyBrandingCssVars(branding);
  }, [tenantId, isAuthenticated, publicBranding]);

  useEffect(() => {
    void loadPublicBranding();
  }, [loadPublicBranding]);

  useEffect(() => {
    void refreshConfig();
  }, [refreshConfig]);

  const branding = useMemo(() => {
    const raw = config?.branding ?? publicBranding ?? defaultBranding();
    return {
      ...defaultBranding(),
      ...raw,
      reportLayout: parseReportLayout(raw.reportLayout)
    };
  }, [config, publicBranding]);

  useEffect(() => {
    applyBrandingCssVars(branding);
  }, [branding]);

  const hasFeature = useCallback(
    (key: FeatureKey): boolean => {
      if (!saas) return true;
      return Boolean(saas.features[key]);
    },
    [saas]
  );

  const hasModule = useCallback(
    (module: string): boolean => {
      const modules = config?.settings?.enabledModules;
      if (!modules?.length) return true;
      return modules.includes(module);
    },
    [config]
  );

  const value = useMemo<TenantContextValue>(
    () => ({
      tenantId,
      config,
      saas,
      branding,
      activeBranch,
      activeBranchLabel,
      setActiveBranch,
      hasFeature,
      hasModule,
      setTenantId(nextTenantId: string) {
        tenantService.setTenantId(nextTenantId);
        setTenantIdState(nextTenantId);
      },
      refreshConfig
    }),
    [tenantId, config, saas, branding, activeBranch, activeBranchLabel, setActiveBranch, hasFeature, hasModule, refreshConfig]
  );

  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
};

export const useTenant = (): TenantContextValue => {
  const context = useContext(TenantContext);
  if (!context) {
    throw new Error("useTenant must be used within TenantProvider");
  }
  return context;
};
