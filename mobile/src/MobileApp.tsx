import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import axios from "axios";
import { ClipboardCheck, MapPin, PackageCheck, Syringe, FileText, Truck } from "lucide-react";
import { useAuth } from "@lis/modules/auth/auth.context";
import { useTenant } from "@lis/modules/tenant/tenant.context";
import { fetchLoginTenantsWithRetry, LoginTenantOption } from "@lis/modules/tenant/loginTenants";
import { hasPermission, normalizeRole, type PermissionSubject } from "@lis/modules/auth/permissions";
import { formatRoleLabel } from "@lis/utils/roleLabels";
import { tokenService } from "@lis/modules/auth/token.service";
import { tenantService } from "@lis/modules/tenant/tenant.service";
import { env } from "@lis/utils/env";
import { isNativeApp, setStoredApiUrl } from "@lis/utils/nativeApp";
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
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingOrgs, setLoadingOrgs] = useState(true);
  const [apiUrl, setApiUrl] = useState(() => env.apiUrl);
  const showServerField = isNativeApp() || Boolean(import.meta.env.VITE_API_URL);

  useEffect(() => {
    if (isAuthenticated) navigate("/", { replace: true });
  }, [isAuthenticated, navigate]);

  const loadLabs = (attempts = 3): void => {
    setLoadingOrgs(true);
    setError("");
    void fetchLoginTenantsWithRetry(attempts, 700)
      .then((options) => {
        const labs = options.filter((t) => t.id !== "platform");
        setTenants(labs);
        const first = labs[0];
        if (first) setTenant(first.id);
        if (labs.length === 0) setError("The lab server answered, but no labs are available.");
      })
      .catch(() => setError("Could not reach the lab server. Keep this PC on, then tap Retry."))
      .finally(() => setLoadingOrgs(false));
  };

  useEffect(() => {
    loadLabs();
  }, []);

  const applyServerUrl = (): void => {
    setStoredApiUrl(apiUrl);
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
            <input
              className="mfield"
              type="url"
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              onBlur={() => {
                applyServerUrl();
                loadLabs(2);
              }}
              placeholder="http://192.168.1.6:5000"
              required
            />
          </label>
        ) : null}
        <label>
          Lab
          <select className="mfield" value={tenantId} onChange={(e) => setTenant(e.target.value)} disabled={loadingOrgs} required>
            {loadingOrgs ? <option>Loading labs…</option> : null}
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
          <input
            className="mfield"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
          />
        </label>
        {error ? <p className="mnote err">{error}</p> : null}
        {error ? (
          <button className="mbtn secondary" type="button" onClick={() => loadLabs(2)}>
            Retry
          </button>
        ) : null}
        <button className="mbtn" type="submit" disabled={busy || loadingOrgs || !tenantId}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p className="mnote" style={{ marginTop: 16 }}>
        <a href={import.meta.env.VITE_DESK_URL || "http://127.0.0.1:5173/login"}>Use the full desk instead</a>
      </p>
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
          <a href={import.meta.env.VITE_DESK_URL || "http://127.0.0.1:5173"}>Desk</a>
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
