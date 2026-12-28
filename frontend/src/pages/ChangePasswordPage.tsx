import { FormEvent, useState } from "react";
import { CheckCircle2, Circle, Eye, EyeOff, KeyRound, Loader2, LogOut, ShieldCheck } from "lucide-react";
import { authService } from "../modules/auth/auth.service";
import { useAuth } from "../modules/auth/auth.context";
import { tokenService } from "../modules/auth/token.service";
import { PASSWORD_MAX_LENGTH, PASSWORD_RULE_TEXT, passwordPolicyError } from "../modules/auth/passwordPolicy";
import { apiErrorMessage } from "../features/b2b/walletTopup";

type PasswordInputProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  placeholder?: string;
  maxLength?: number;
  describedBy?: string;
  invalid?: boolean;
  disabled?: boolean;
};

const PasswordInput = ({
  id,
  label,
  value,
  onChange,
  autoComplete,
  placeholder = "••••••••••••",
  maxLength,
  describedBy,
  invalid,
  disabled
}: PasswordInputProps): JSX.Element => {
  const [visible, setVisible] = useState(false);

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={visible ? "text" : "password"}
          className={`w-full rounded-lg border bg-background px-3.5 py-2.5 pr-10 text-sm text-foreground placeholder:text-muted-foreground/60 transition focus:outline-none focus:ring-2 ${
            invalid
              ? "border-rose-500/70 focus:border-rose-500 focus:ring-rose-500/20"
              : "border-border focus:border-primary focus:ring-primary/20"
          }`}
          autoComplete={autoComplete}
          placeholder={placeholder}
          maxLength={maxLength}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          disabled={disabled}
          required
        />
        <button
          type="button"
          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          tabIndex={-1}
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
};

/** Shown in place of the app while the signed-in account still has an administrator-issued temporary password. */
export const ChangePasswordPage = (): JSX.Element => {
  const { user, refreshProfile, logout } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const policyError = next ? passwordPolicyError(next) : null;
  const lengthOk = next.length >= 12 && next.length <= PASSWORD_MAX_LENGTH;
  const differsFromCurrent = next.length > 0 && current.length > 0 && next !== current;
  const mismatch = confirm.length > 0 && confirm !== next;
  const matchesConfirm = next.length > 0 && confirm === next;

  const onSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    const problem = passwordPolicyError(next) ?? (confirm !== next ? "Passwords do not match" : null);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { accessToken } = await authService.changePassword(current, next);
      tokenService.setAccessToken(accessToken);
      await refreshProfile();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not change password."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas-subtle p-4">
      <form
        onSubmit={(e) => void onSubmit(e)}
        className="w-full max-w-md space-y-5 rounded-2xl border border-border bg-card p-6 sm:p-7 shadow-xl"
        aria-labelledby="change-password-title"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 border border-primary/25 text-primary">
            <KeyRound className="h-5 w-5" aria-hidden />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-primary flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Account Security
            </p>
            <h1 id="change-password-title" className="text-xl font-bold tracking-tight text-foreground">
              Set your own password
            </h1>
          </div>
        </div>

        <p className="text-sm leading-relaxed text-muted-foreground rounded-lg border border-border/60 bg-background/50 px-3.5 py-2.5">
          {user?.email ? <strong className="text-foreground">{user.email}</strong> : "Your account"} is using a
          temporary password issued by your laboratory administrator. Choose a new password to continue.
        </p>

        <div className="space-y-4">
          <PasswordInput
            id="cp-current"
            label="Temporary password"
            value={current}
            onChange={setCurrent}
            autoComplete="current-password"
            disabled={busy}
          />

          <div className="space-y-2">
            <PasswordInput
              id="cp-next"
              label="New password"
              value={next}
              onChange={setNext}
              autoComplete="new-password"
              maxLength={PASSWORD_MAX_LENGTH}
              describedBy="new-password-hint"
              invalid={Boolean(policyError)}
              disabled={busy}
            />
            <span
              id="new-password-hint"
              className={`block text-xs ${policyError ? "text-rose-400" : "text-muted-foreground"}`}
            >
              {policyError ?? PASSWORD_RULE_TEXT}
            </span>
          </div>

          <div className="space-y-1.5">
            <PasswordInput
              id="cp-confirm"
              label="Confirm new password"
              value={confirm}
              onChange={setConfirm}
              autoComplete="new-password"
              maxLength={PASSWORD_MAX_LENGTH}
              invalid={mismatch}
              disabled={busy}
            />
            {mismatch && <span className="block text-xs text-rose-400">Passwords do not match</span>}
          </div>

          {/* Live password checklist */}
          <ul className="space-y-1.5 rounded-lg border border-border/60 bg-background/40 px-3.5 py-2.5 text-xs">
            {[
              { ok: lengthOk, text: "12–72 characters long" },
              { ok: differsFromCurrent, text: "Different from temporary password" },
              { ok: matchesConfirm, text: "Matches confirmation password" }
            ].map((rule) => (
              <li
                key={rule.text}
                className={`flex items-center gap-2 ${rule.ok ? "text-emerald-400" : "text-muted-foreground"}`}
              >
                {rule.ok ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                ) : (
                  <Circle className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden />
                )}
                <span>{rule.text}</span>
              </li>
            ))}
          </ul>
        </div>

        {error && (
          <p
            className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
            role="alert"
          >
            {error}
          </p>
        )}

        <div className="flex items-center justify-between gap-3 pt-2 border-t border-border/60">
          <button
            type="button"
            className="btn btn-secondary inline-flex items-center gap-1.5"
            onClick={() => void logout()}
            disabled={busy}
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden />
            <span>Sign out</span>
          </button>
          <button
            type="submit"
            className="btn btn-primary inline-flex items-center gap-2"
            disabled={busy || !current || Boolean(policyError) || !next || mismatch}
            data-testid="change-password-submit"
          >
            {busy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                <span>Saving…</span>
              </>
            ) : (
              <span>Save password</span>
            )}
          </button>
        </div>
      </form>
    </main>
  );
};
