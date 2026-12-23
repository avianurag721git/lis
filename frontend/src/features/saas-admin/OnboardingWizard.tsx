import { FormEvent, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Eye, EyeOff, Loader2 } from "lucide-react";
import { tokenService } from "../../modules/auth/token.service";
import { useTenant } from "../../modules/tenant/tenant.context";
import { useAuth } from "../../modules/auth/auth.context";
import { normalizeRole } from "../../modules/auth/permissions";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_RULE_TEXT,
  passwordPolicyError
} from "../../modules/auth/passwordPolicy";
import { saasAdminApi } from "./saasAdmin.service";

type Step = 1 | 2 | 3 | 4;

const PLANS = [
  { id: "STARTER" as const, label: "Starter", price: "$99/mo", desc: "1 branch · 10 users" },
  { id: "PRO" as const, label: "Pro", price: "$299/mo", desc: "5 branches · 50 users" },
  { id: "ENTERPRISE" as const, label: "Enterprise", price: "$799/mo", desc: "Unlimited scale" }
];

export const OnboardingWizard = (): JSX.Element => {
  const navigate = useNavigate();
  const { user, login } = useAuth();
  const { setTenantId } = useTenant();
  const qc = useQueryClient();
  const isSuperAdmin = Boolean(user && normalizeRole(user.role) === "SUPER_ADMIN");

  const [step, setStep] = useState<Step>(1);
  const [labName, setLabName] = useState("");
  const [labAddress, setLabAddress] = useState("");
  const [nablRegNo, setNablRegNo] = useState("");
  const [subdomain, setSubdomain] = useState("");
  const [subAvailable, setSubAvailable] = useState<boolean | null>(null);
  const [plan, setPlan] = useState<(typeof PLANS)[number]["id"]>("STARTER");
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [signInFailed, setSignInFailed] = useState(false);
  const [primaryColor, setPrimaryColor] = useState("#0b5cab");
  const [secondaryColor, setSecondaryColor] = useState("#b91c1c");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [createdLab, setCreatedLab] = useState<{ id: string; subdomain: string } | null>(null);

  useEffect(() => {
    if (subdomain.length < 2) {
      setSubAvailable(null);
      return;
    }
    const timer = setTimeout(() => {
      void saasAdminApi.checkSubdomain(subdomain).then(setSubAvailable).catch(() => setSubAvailable(false));
    }, 400);
    return () => clearTimeout(timer);
  }, [subdomain]);

  const next = (): void => setStep((s) => Math.min(4, s + 1) as Step);
  const back = (): void => setStep((s) => Math.max(1, s - 1) as Step);

  const passwordProblem = passwordPolicyError(adminPassword);
  const confirmProblem =
    confirmPassword && confirmPassword !== adminPassword ? "Passwords do not match." : null;

  const handleSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setError("");
    setPasswordTouched(true);
    if (passwordProblem) {
      setError(passwordProblem);
      return;
    }
    if (confirmPassword !== adminPassword) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        labName,
        subdomain,
        plan,
        adminName,
        adminEmail,
        adminPassword,
        labAddress,
        nablRegNo,
        primaryColor,
        secondaryColor
      };
      const result = isSuperAdmin ? await saasAdminApi.onboard(payload) : await saasAdminApi.trialOnboard(payload);

      setCreatedLab({ id: result.tenant.id, subdomain: result.tenant.subdomain });
      void qc.invalidateQueries({ queryKey: ["saas-overview"] });
      void qc.invalidateQueries({ queryKey: ["saas-tenants-list"] });
      void qc.invalidateQueries({ queryKey: ["saas-tenants"] });
      void qc.invalidateQueries({ queryKey: ["saas-subscriptions"] });
      void qc.invalidateQueries({ queryKey: ["saas-system-health"] });
      if (!isSuperAdmin) {
        // Sign the new lab manager in with the credentials just entered; no token is returned by signup.
        tokenService.clear();
        setTenantId(result.tenant.id);
        try {
          await login({ email: adminEmail.trim(), password: adminPassword });
          navigate("/setup", { replace: true });
          return;
        } catch {
          setSignInFailed(true);
        }
      }
      setDone(true);
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
      const serverMessage =
        axiosErr?.response?.data?.message ||
        axiosErr?.message ||
        "Sign-up failed. Subdomain may be taken or server unavailable.";
      setError(serverMessage);
    } finally {
      setSubmitting(false);
    }
  };

  if (done) {
    if (isSuperAdmin) {
      return (
        <div className="onboard-success rounded-2xl border border-primary/20 bg-card p-8 text-center max-w-lg mx-auto shadow-lg space-y-4">
          <CheckCircle2 size={56} className="text-emerald-500 mx-auto" />
          <h2 className="text-xl font-bold text-foreground">{labName} Successfully Provisioned!</h2>
          <p className="text-xs text-muted-foreground">
            The laboratory tenant has been created with isolated schema, standard clinical catalog, and primary administrator credentials.
          </p>

          <div className="rounded-xl border border-border bg-muted/40 p-3.5 text-left space-y-2 text-xs font-mono">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Tenant Slug:</span>
              <span className="font-bold text-foreground">{createdLab?.subdomain || subdomain}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Admin Account:</span>
              <span className="font-bold text-foreground">{adminEmail}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Selected Plan:</span>
              <span className="font-bold text-primary">{plan}</span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => navigate("/saas-admin?tab=tenants")}
              className="w-full sm:w-auto px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:brightness-110 transition-all shadow-sm"
            >
              Go to Labs Directory
            </button>
            <button
              type="button"
              onClick={() => {
                setDone(false);
                setStep(1);
                setLabName("");
                setSubdomain("");
                setAdminEmail("");
                setAdminName("");
                setAdminPassword("");
              }}
              className="w-full sm:w-auto px-4 py-2 rounded-lg border border-border bg-card text-xs font-medium text-foreground hover:bg-muted transition-colors"
            >
              Provision Another Lab
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="onboard-success" role="status">
        <CheckCircle2 size={48} color="var(--primary-color)" />
        <h2>{labName} has been created</h2>
        <p>
          {signInFailed
            ? "We could not sign you in automatically. Sign in with the email and password you just chose to continue setup."
            : "Continue to sign in and finish setting up your laboratory."}
        </p>
        <button type="button" className="btn btn-primary login-submit" onClick={() => navigate("/login?next=/setup")}>
          Sign in to continue setup
        </button>
      </div>
    );
  }

  return (
    <div className="onboard-wizard">
      <div className="onboard-steps">
        {[1, 2, 3, 4].map((n) => (
          <span key={n} className={`onboard-step ${step >= n ? "onboard-step--active" : ""}`}>
            {n}
          </span>
        ))}
      </div>

      <form className="auth-card auth-card--wide onboard-form" onSubmit={handleSubmit}>
        {step === 1 ? (
          <>
            <h2>Your lab details</h2>
            <label>
              Lab name
              <input value={labName} onChange={(e) => setLabName(e.target.value)} required />
            </label>
            <label>
              Lab address (shown on reports)
              <input value={labAddress} onChange={(e) => setLabAddress(e.target.value)} />
            </label>
            <label>
              NABL registration no. (optional)
              <input
                value={nablRegNo}
                onChange={(e) => setNablRegNo(e.target.value)}
                maxLength={80}
                aria-describedby="signup-nabl-hint"
              />
            </label>
            <p id="signup-nabl-hint" className="login-hint">
              Only enter this if your laboratory holds a current NABL accreditation. Reports show an accreditation mark
              only when a registration number is configured.
            </p>
            <div className="onboard-colors">
              <label>
                Primary color
                <input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} />
              </label>
              <label>
                Secondary color
                <input type="color" value={secondaryColor} onChange={(e) => setSecondaryColor(e.target.value)} />
              </label>
            </div>
            <button type="button" className="btn btn-primary login-submit" onClick={next} disabled={!labName.trim()}>
              Next
            </button>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <h2>Choose your subdomain</h2>
            <p className="login-hint">
              Your lab portal: <strong>{subdomain || "yourlab"}.yourplatform.com</strong>
            </p>
            <label>
              Subdomain
              <input
                value={subdomain}
                onChange={(e) => setSubdomain(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                pattern="[a-z0-9-]+"
                required
              />
            </label>
            {subAvailable === true ? <p className="status-ok">Available</p> : null}
            {subAvailable === false ? <p className="status-error">Already taken</p> : null}
            <div className="onboard-nav">
              <button type="button" onClick={back}>
                Back
              </button>
              <button type="button" className="btn btn-primary login-submit" onClick={next} disabled={!subdomain || subAvailable === false}>
                Next
              </button>
            </div>
          </>
        ) : null}

        {step === 3 ? (
          <>
            <h2>Pick a plan</h2>
            <div className="plan-grid">
              {PLANS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`plan-card ${plan === p.id ? "plan-card--selected" : ""}`}
                  onClick={() => setPlan(p.id)}
                >
                  <strong>{p.label}</strong>
                  <span>{p.price}</span>
                  <small>{p.desc}</small>
                </button>
              ))}
            </div>
            <div className="onboard-nav">
              <button type="button" onClick={back}>
                Back
              </button>
              <button type="button" className="btn btn-primary login-submit" onClick={next}>
                Next
              </button>
            </div>
          </>
        ) : null}

        {step === 4 ? (
          <>
            <h2>Admin account</h2>
            <label>
              Your name
              <input value={adminName} onChange={(e) => setAdminName(e.target.value)} required />
            </label>
            <label>
              Work email
              <input type="email" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} required />
            </label>
            <label htmlFor="signup-admin-password">
              Password
              <div className="password-field">
                <input
                  id="signup-admin-password"
                  type={showPassword ? "text" : "password"}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  onBlur={() => setPasswordTouched(true)}
                  minLength={PASSWORD_MIN_LENGTH}
                  maxLength={PASSWORD_MAX_LENGTH}
                  required
                  autoComplete="new-password"
                  aria-describedby="signup-password-rule"
                  aria-invalid={passwordTouched && Boolean(passwordProblem)}
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
                  <span className="password-toggle__text">{showPassword ? "Hide" : "Show"}</span>
                </button>
              </div>
            </label>
            <p id="signup-password-rule" className={passwordTouched && passwordProblem ? "status-error" : "login-hint"}>
              {passwordTouched && passwordProblem ? passwordProblem : PASSWORD_RULE_TEXT}
            </p>
            <label htmlFor="signup-admin-password-confirm">
              Confirm password
              <input
                id="signup-admin-password-confirm"
                type={showPassword ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                maxLength={PASSWORD_MAX_LENGTH}
                required
                autoComplete="new-password"
                aria-invalid={Boolean(confirmProblem)}
              />
            </label>
            {confirmProblem ? <p className="status-error">{confirmProblem}</p> : null}
            {error ? (
              <p className="status-error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="onboard-nav">
              <button type="button" onClick={back}>
                Back
              </button>
              <button
                type="submit"
                className="btn btn-primary login-submit"
                disabled={submitting || Boolean(passwordProblem) || confirmPassword !== adminPassword}
              >
                {submitting ? (
                  <>
                    <Loader2 className="spin" size={18} aria-hidden /> Launching…
                  </>
                ) : (
                  "Launch my LIS"
                )}
              </button>
            </div>
          </>
        ) : null}
      </form>
    </div>
  );
};
