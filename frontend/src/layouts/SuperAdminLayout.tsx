/**
 * SuperAdminLayout — dedicated shell for the platform admin portal.
 * Replaces the lab MainLayout (no lab sidebar, no lab header).
 * Provides its own top navigation bar focused on platform-level actions.
 */
import { useCallback, useEffect, useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  Activity,
  Building2,
  ChevronDown,
  Cpu,
  CreditCard,
  LayoutDashboard,
  Loader2,
  LogOut,
  PlusCircle,
  Shield,
  Users
} from "lucide-react";
import { AnimatePresence } from "framer-motion";
import { useAuth } from "../modules/auth/auth.context";
import { SESSION_EXPIRED_PLATFORM_EVENT } from "../modules/platform-auth/platformAuth.service";
import { PageTransition } from "../components/PageTransition";
import { ThemeToggle } from "../components/ThemeToggle";
import { ButtonSpinner } from "../components/ButtonSpinner";

type NavItem = {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string; size?: number }>;
};

const NAV_ITEMS: NavItem[] = [
  { to: "/superadmin", label: "Command Center", icon: LayoutDashboard },
  { to: "/superadmin?tab=tenants", label: "Tenant Labs", icon: Building2 },
  { to: "/superadmin?tab=subscriptions", label: "Subscriptions", icon: CreditCard },
  { to: "/superadmin?tab=users", label: "Global Users", icon: Users },
  { to: "/superadmin?tab=health", label: "System Health", icon: Activity },
  { to: "/superadmin?tab=onboard", label: "Onboard Lab", icon: PlusCircle },
  { to: "/audit-logs", label: "Audit Trail", icon: Shield },
  { to: "/operations", label: "Background Jobs", icon: Cpu }
];

export const SuperAdminLayout = (): JSX.Element => {
  const { user, logout, isLoggingOut } = useAuth();
  const navigate = useNavigate();
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  useEffect(() => {
    const onExpired = (): void => {
      void navigate("/superadmin/login", { replace: true });
    };
    window.addEventListener(SESSION_EXPIRED_PLATFORM_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_PLATFORM_EVENT, onExpired);
  }, [navigate]);

  const handleLogout = useCallback(async () => {
    setUserMenuOpen(false);
    await logout();
    navigate("/superadmin/login", { replace: true });
  }, [logout, navigate]);

  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      {/* Top navigation bar */}
      <header className="sticky top-0 z-40 border-b border-border bg-surface/80 backdrop-blur-sm">
        <div className="mx-auto max-w-screen-2xl px-4 h-14 flex items-center justify-between gap-4">
          {/* Brand mark */}
          <Link to="/superadmin" className="flex items-center gap-2.5 shrink-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/15 border border-primary/25">
              <Shield className="h-4 w-4 text-primary" />
            </div>
            <div className="hidden sm:block">
              <p className="text-xs font-semibold text-primary leading-none">Platform Admin</p>
              <p className="text-[10px] text-muted-foreground leading-none mt-0.5">DiagLab SaaS Console</p>
            </div>
          </Link>

          {/* Primary nav links — hidden on mobile, shown on md+ */}
          <nav className="hidden md:flex items-center gap-1 overflow-x-auto scrollbar-none" aria-label="Platform navigation">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
              const isActive =
                to === "/superadmin"
                  ? window.location.pathname === "/superadmin" && !window.location.search
                  : window.location.href.includes(to);
              return (
                <NavLink
                  key={to}
                  to={to}
                  end={to === "/superadmin"}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all whitespace-nowrap ${
                    isActive
                      ? "bg-primary/10 text-primary border border-primary/20"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                  }`}
                >
                  <Icon size={14} className="shrink-0" />
                  {label}
                </NavLink>
              );
            })}
          </nav>

          {/* Right: theme toggle + user menu */}
          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle />

            <div className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((v) => !v)}
                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted/60 transition-colors border border-transparent hover:border-border"
                aria-expanded={userMenuOpen}
                aria-haspopup="menu"
              >
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/20 text-primary font-bold text-[11px]">
                  {(user?.name ?? user?.email ?? "S").charAt(0).toUpperCase()}
                </div>
                <span className="hidden sm:block max-w-[120px] truncate">
                  {user?.name ?? user?.email ?? "Super Admin"}
                </span>
                <ChevronDown size={12} className={`text-muted-foreground transition-transform ${userMenuOpen ? "rotate-180" : ""}`} />
              </button>

              {userMenuOpen ? (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setUserMenuOpen(false)}
                    aria-hidden
                  />
                  <div
                    className="absolute right-0 top-full mt-1 z-50 w-52 rounded-xl border border-border bg-surface shadow-lg py-1"
                    role="menu"
                  >
                    <div className="px-3 py-2 border-b border-border mb-1">
                      <p className="text-xs font-semibold text-foreground truncate">{user?.name ?? "Super Admin"}</p>
                      <p className="text-[11px] text-muted-foreground truncate">{user?.email}</p>
                      <span className="inline-flex items-center gap-1 mt-1 rounded-full px-1.5 py-0.5 bg-primary/10 text-primary text-[10px] font-semibold">
                        <Shield size={9} />
                        Platform Admin
                      </span>
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      className="flex w-full items-center gap-2 px-3 py-2 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
                      onClick={() => void handleLogout()}
                      disabled={isLoggingOut}
                    >
                      {isLoggingOut ? <Loader2 size={14} className="animate-spin" /> : <LogOut size={14} />}
                      Sign out
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>

        {/* Mobile nav scrollable row */}
        <div className="md:hidden flex items-center gap-1 overflow-x-auto scrollbar-none px-4 pb-2">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/superadmin"}
              className={({ isActive }) =>
                `inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? "bg-primary/10 text-primary border border-primary/20"
                    : "text-muted-foreground hover:text-foreground"
                }`
              }
            >
              <Icon size={13} className="shrink-0" />
              {label}
            </NavLink>
          ))}
        </div>
      </header>

      {/* Page content */}
      <main className="flex-1 mx-auto w-full max-w-screen-2xl px-4 py-6">
        <AnimatePresence mode="wait">
          <PageTransition>
            <Outlet />
          </PageTransition>
        </AnimatePresence>
      </main>
    </div>
  );
};
