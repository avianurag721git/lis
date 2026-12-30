import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import axios from "axios";
import { ClipboardCheck, Eye, EyeOff, MapPin, PackageCheck, Syringe, FileText, Truck } from "lucide-react";
import { useAuth } from "@lis/modules/auth/auth.context";
import { useTenant } from "@lis/modules/tenant/tenant.context";
import { fetchLoginTenantsWithRetry, LoginTenantOption } from "@lis/modules/tenant/loginTenants";
import { hasPermission, normalizeRole, type PermissionSubject } from "@lis/modules/auth/permissions";
import { formatRoleLabel } from "@lis/utils/roleLabels";
import { tokenService } from "@lis/modules/auth/token.service";
import { tenantService } from "@lis/modules/tenant/tenant.service";
import { env } from "@lis/utils/env";
import { deskOrigin, getStoredApiUrl, isNativeApp, setStoredApiUrl } from "@lis/utils/nativeApp";
import { applyLiveUpdate, getCurrentMobileVersion } from "./liveUpdate";
import {
  MobileApproveScreen,
  MobileCollectScreen,
  MobileDispatchScreen,
  MobileReceiveScreen,
  MobileReportsScreen,
  MobileTrackScreen
} from "./MobileScreens";
import "./mobile.css";

type Tab = { to: string; label: string; icon: typeof Syringe };

const tabsFor = (user: PermissionSubject): Tab[] => {
  const tabs: Tab[] = [];
  if (hasPermission(user, "ORDER_CREATE")) tabs.push({ to: "/dispatch", label: "Dispatch", icon: Truck });
  if (hasPermission(user, "SAMPLE_COLLECT")) tabs.push({ to: "/collect", label: "Collect", icon: Syringe });
  if (hasPermission(user, "SAMPLE_RECEIVE")) tabs.push({ to: "/receive", label: "Receive", icon: PackageCheck });
  if (hasPermission(user, "PATHOLOGIST_VERIFY")) tabs.push({ to: "/approve", label: "Approve", icon: ClipboardCheck });
  if (
    hasPermission(user, "SAMPLE_COLLECT") ||
    hasPermission(user, "SAMPLE_RECEIVE") ||
    hasPermission(user, "ORDER_CREATE") ||
    hasPermission(user, "ANALYTICS_VIEW")
  ) {
    tabs.push({ to: "/track", label: "Track", icon: MapPin });
  }
  if (normalizeRole(user.role) === "PATIENT") tabs.push({ to: "/reports", label: "Reports", icon: FileText });
  if (tabs.length === 0) tabs.push({ to: "/reports", label: "Reports", icon: FileText });
  return tabs;
};

export const MobileLogin = (): JSX.Element => {
  const { login, isAuthenticated, isRestoring } = useAuth();
  const { setTenantId } = useTenant();
  const navigate = useNavigate();
  const [tenants, setTenants] = useState<LoginTenantOption[]>([]);
  const [tenantId, setTenant] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingOrgs, setLoadingOrgs] = useState(false);
  const [apiUrl, setApiUrl] = useState(() => getStoredApiUrl() || (isNativeApp() ? "" : env.apiUrl));
  const showServerField = isNativeApp() || Boolean(import.meta.env.VITE_API_URL);

  useEffect(() => {
    if (isAuthenticated) navigate("/", { replace: true });
  }, [isAuthenticated, navigate]);

  const loadLabs = async (overrideUrl?: string): Promise<void> => {
    const targetUrl = (overrideUrl ?? apiUrl).trim().replace(/\/$/, "");
    if (isNativeApp() && !targetUrl) {
      setTenants([]);
      setTenant("");
      setLoadingOrgs(false);
      setError("Enter your Lab server URL (e.g. http://192.168.1.6:5000) and tap Connect.");
      return;
    }
    setLoadingOrgs(true);
    setError("");
    try {
      const base = targetUrl || env.apiUrl;
      const { data } = await axios.get<{ tenants: LoginTenantOption[] }>(`${base.replace(/\/$/, "")}/tenants`, {
        timeout: 6000
      });
      const labs = (data.tenants ?? []).filter((t) => t.id !== "platform");
      setTenants(labs);
      const first = labs[0];
      if (first) setTenant(first.id);
      if (labs.length === 0) setError("The lab server answered, but no labs are available.");
    } catch {
      setTenants([]);
      setTenant("");
      setError("Could not reach the lab server. Check the IP/URL and Wi-Fi, then tap Retry.");
    } finally {
      setLoadingOrgs(false);
    }
  };

  useEffect(() => {
    void loadLabs();
  }, []);

  const applyServerUrl = (): void => {
    setStoredApiUrl(apiUrl);
  };

  const connectServer = async (): Promise<void> => {
    const trimmed = apiUrl.trim().replace(/\/$/, "");
    setStoredApiUrl(trimmed);
    const jumped = await applyLiveUpdate(trimmed);
    if (!jumped) {
      await loadLabs(trimmed);
    }
  };

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!tenantId || busy) return;
    setBusy(true);
    setError("");
    applyServerUrl();
    try {
      tokenService.clear();
      setTenantId(tenantId);
      tenantService.setTenantId(tenantId);
      const session = await login({ email, password });
      if (session.tenantId && session.tenantId !== tenantId) {
        setTenantId(session.tenantId);
        tenantService.setTenantId(session.tenantId);
      }
      navigate("/", { replace: true });
    } catch (err) {
      const message = axios.isAxiosError(err)
        ? ((err.response?.data as { message?: string } | undefined)?.message ?? "Sign-in failed.")
        : "Sign-in failed.";
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  if (isRestoring) {
    return (
      <div className="mlogin">
        <p className="mnote">Restoring your session…</p>
      </div>
    );
  }

  return (
    <div className="mlogin">
      <p className="mchip">DiagLab field app</p>
      <h1>Sign in</h1>
      <p className="mnote">Collectors, receiving, and pathologist approval on one phone.</p>
      <form onSubmit={(e) => void submit(e)}>
        {showServerField ? (
          <label>
            Lab server
            <div className="mserver-row">
              <input
                className="mfield"
                type="url"
                value={apiUrl}
                onChange={(e) => setApiUrl(e.target.value)}
                placeholder="http://192.168.1.6:5000"
                required
              />
              <button
                className="mbtn secondary"
                type="button"
                onClick={() => void connectServer()}
                disabled={loadingOrgs || !apiUrl.trim()}
              >
                Connect
              </button>
            </div>
          </label>
        ) : null}
        <label>
          Lab
          <select className="mfield" value={tenantId} onChange={(e) => setTenant(e.target.value)} disabled={loadingOrgs || tenants.length === 0} required>
            {loadingOrgs ? <option value="">Loading labs…</option> : null}
            {!loadingOrgs && tenants.length === 0 ? <option value="">No labs loaded</option> : null}
            {tenants.map((tenant) => (
              <option key={tenant.id} value={tenant.id}>
                {tenant.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Email
          <input className="mfield" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
        </label>
        <label>
          Password
          <div className="mpass-wrap">
            <input
              className="mfield"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
            />
            <button
              type="button"
              className="mpass-toggle"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              title={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
            </button>
          </div>
        </label>
        {error ? <p className="mnote err">{error}</p> : null}
        {error ? (
          <button className="mbtn secondary" type="button" onClick={() => void loadLabs()}>
            Retry
          </button>
        ) : null}
        <button className="mbtn" type="submit" disabled={busy || loadingOrgs || !tenantId}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <div className="mlogin-footer">
        <a className="mlink" href={`${deskOrigin()}/login`}>
          Use the full desk instead
        </a>
        <span className="mver">Build: {getCurrentMobileVersion()}</span>
      </div>
    </div>
  );
};

export const MobileGate = (): JSX.Element => {
  const { isAuthenticated, isRestoring } = useAuth();
  if (isRestoring) {
    return (
      <div className="mlogin">
        <p className="mnote">Restoring your session…</p>
      </div>
    );
  }
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <MobileShell />;
};

const MobileShell = (): JSX.Element => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const tabs = useMemo(() => (user ? tabsFor(user) : []), [user]);
  const title =
    tabs.find((tab) => location.pathname === tab.to || location.pathname.startsWith(`${tab.to}/`))?.label ??
    (normalizeRole(user?.role ?? "") === "PATIENT" ? "My reports" : "Field");

  return (
    <div className="mapp">
      <header className="mapp-top">
        <div>
          <h1>{title}</h1>
          <p>
            {user?.name || user?.email} · {formatRoleLabel(user?.role)}
          </p>
        </div>
        <div style={{ display: "flex", gap: 12 }}>
          <a href={deskOrigin()}>Desk</a>
          <button
            type="button"
            className="linkish"
            onClick={() => {
              void logout().then(() => navigate("/login", { replace: true }));
            }}
          >
            Sign out
          </button>
        </div>
      </header>
      <main className="mapp-main">
        <Routes>
          <Route index element={<Navigate to={(tabs[0]?.to ?? "/reports").replace(/^\//, "")} replace />} />
          <Route path="dispatch" element={<MobileDispatchScreen />} />
          <Route path="collect" element={<MobileCollectScreen />} />
          <Route path="receive" element={<MobileReceiveScreen />} />
          <Route path="approve" element={<MobileApproveScreen />} />
          <Route path="track" element={<MobileTrackScreen />} />
          <Route path="reports" element={<MobileReportsScreen />} />
        </Routes>
      </main>
      <nav className="mapp-nav" aria-label="Mobile">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = location.pathname === tab.to;
          return (
            <Link key={tab.to} to={tab.to} className={active ? "is-active" : undefined} aria-current={active ? "page" : undefined}>
              <Icon size={18} aria-hidden />
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
};
