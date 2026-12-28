/**
 * SuperAdminLoginPage — dedicated login for SUPER_ADMIN (platform owner).
 * Accessible at /superadmin/login.
 * Uses /platform-auth/login — no tenant picker needed.
 */
import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import axios from "axios";
import { motion, useReducedMotion } from "framer-motion";
import { Eye, EyeOff, Loader2, Shield } from "lucide-react";
import { useAuth } from "../modules/auth/auth.context";
import { normalizeRole } from "../modules/auth/permissions";
import { platformAuthService } from "../modules/platform-auth/platformAuth.service";
import { tokenService } from "../modules/auth/token.service";
import { tenantService } from "../modules/tenant/tenant.service";
import { ThemeModeSelect } from "../components/ThemeToggle";

const brandEase = [0.22, 1, 0.36, 1] as const;

export const SuperAdminLoginPage = (): JSX.Element => {
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const { user, isRestoring, isAuthenticated, refreshProfile } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // If already authenticated as SUPER_ADMIN, go straight to the console.
  useEffect(() => {
    if (!isRestoring && isAuthenticated && user && normalizeRole(user.role) === "SUPER_ADMIN") {
      navigate("/superadmin", { replace: true });
    }
  }, [isRestoring, isAuthenticated, user, navigate]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (submitting) return;
    setError("");
    setSubmitting(true);

    try {
      tokenService.clear();
      const response = await platformAuthService.login({ email, password });

      if (normalizeRole(response.user.role) !== "SUPER_ADMIN") {
        setError("This portal is restricted to platform administrators only.");
        setSubmitting(false);
        return;
      }

      tokenService.setTokens({
        accessToken: response.accessToken,
        ...(response.refreshToken ? { refreshToken: response.refreshToken } : {})
      });
      // Set platform tenant so subsequent API calls carry the right context.
      tenantService.setTenantId(response.user.tenantId ?? "platform");

      // Hydrate auth context from the stored token (same pattern as page-load session restore).
      await refreshProfile();

      navigate("/superadmin", { replace: true });
    } catch (err) {
      if (axios.isAxiosError(err)) {
        const apiMsg = (err.response?.data as { message?: string } | undefined)?.message;
        const apiCode = (err.response?.data as { code?: string } | undefined)?.code;
        if (err.response?.status === 401 || apiCode === "INVALID_CREDENTIALS") {
          setError("Invalid credentials. Check your administrator email and password.");
        } else if (apiCode === "NOT_SUPER_ADMIN") {
          setError("Access denied. This portal is for platform administrators only.");
        } else if (err.code === "ECONNABORTED") {
          setError("Sign-in timed out. The API may be slow or unreachable — try again.");
        } else if (!err.response) {
          setError("Cannot reach the API server. Is the backend running?");
        } else {
          setError(apiMsg ?? "Sign-in failed. Please try again.");
        }
      } else {
        setError("Sign-in failed. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const fadeUp = (delay: number) =>
    reduceMotion
      ? { initial: false as const, animate: { opacity: 1 } }
      : {
          initial: { opacity: 0, y: 18 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.55, delay, ease: brandEase }
        };

  return (
    <div className="login-shell">
      <div className="login-shell__theme">
        <ThemeModeSelect />
      </div>

      {/* Left brand panel */}
      <section className="login-brand" aria-label="Platform">
        <div className="login-brand__atmosphere" aria-hidden>
          <div className="login-brand__grid" />
          <div className="login-brand__orb login-brand__orb--a" />
          <div className="login-brand__orb login-brand__orb--b" />
          <div className="login-brand__scan" />
        </div>

        <motion.div
          className="login-brand__content"
          initial={reduceMotion ? false : { opacity: 0, x: -24 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.7, ease: brandEase }}
        >
          <div className="login-brand__mark">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/15 border border-primary/30">
              <Shield className="h-8 w-8 text-primary" />
            </div>
          </div>

          <p className="login-brand__kicker">Platform Administration</p>
          <h1 className="login-brand__title">
            SuperAdmin Portal
          </h1>
          <p className="login-brand__lede">
            Manage tenants, subscriptions, global users, and system health across all connected laboratory facilities.
          </p>

          <ul className="mt-6 space-y-2 text-sm text-slate-300" aria-label="Portal capabilities">
            {[
              "Multi-tenant provisioning & lifecycle",
              "Subscription & MRR management",
              "Global user directory",
              "System health & background ops"
            ].map((item) => (
              <li key={item} className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-teal-400 shrink-0" />
                {item}
              </li>
            ))}
          </ul>
        </motion.div>
      </section>

      {/* Right login panel */}
      <section className="login-panel" aria-label="Sign in">
        <motion.form
          className="login-card"
          onSubmit={(e) => void handleSubmit(e)}
          aria-busy={submitting}
          initial={reduceMotion ? false : { opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65, delay: 0.12, ease: brandEase }}
          noValidate
        >
          <motion.div className="login-card__header" {...fadeUp(0.18)}>
            <div className="flex items-center gap-2 mb-2 text-xs font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400">
              <Shield className="h-4 w-4" />
              <span>Platform Admin</span>
            </div>
            <h2 className="login-card__title">Sign in to Admin Portal</h2>
            <p className="login-card__hint">
              Restricted access — platform administrators only.
            </p>
          </motion.div>

          {error ? (
            <motion.p className="login-error-banner" role="alert" {...fadeUp(0)}>
              {error}
            </motion.p>
          ) : null}

          <motion.div className="login-field-group" {...fadeUp(0.26)}>
            <label htmlFor="sa-email">Administrator email</label>
            <input
              id="sa-email"
              type="email"
              autoComplete="username"
              className="login-field"
              placeholder="admin@lis.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={submitting}
            />
          </motion.div>

          <motion.div className="login-field-group" {...fadeUp(0.34)}>
            <label htmlFor="sa-password">Password</label>
            <div className="relative">
              <input
                id="sa-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                className="login-field pr-11"
                placeholder="••••••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={submitting}
              />
              <button
                type="button"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                tabIndex={-1}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </motion.div>

          <motion.div {...fadeUp(0.42)}>
            <button
              type="submit"
              className="login-submit"
              disabled={submitting || !email || !password}
              aria-busy={submitting}
            >
              <span className="inline-flex items-center justify-center gap-2">
                {submitting ? (
                  <>
                    <Loader2 size={16} className="spin" aria-hidden />
                    <span>Signing in…</span>
                  </>
                ) : (
                  <>
                    <Shield size={16} aria-hidden />
                    <span>Sign in to Platform Admin</span>
                  </>
                )}
              </span>
            </button>
          </motion.div>

          <p className="login-card__hint mt-6 text-center text-sm">
            Are you a lab user?{" "}
            <Link to="/login">Go to lab login</Link>
          </p>
        </motion.form>
      </section>
    </div>
  );
};
