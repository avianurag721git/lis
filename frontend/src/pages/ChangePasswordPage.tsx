import { FormEvent, useState } from "react";
import { KeyRound } from "lucide-react";
import { authService } from "../modules/auth/auth.service";
import { useAuth } from "../modules/auth/auth.context";
import { tokenService } from "../modules/auth/token.service";
import { PASSWORD_MAX_LENGTH, PASSWORD_RULE_TEXT, passwordPolicyError } from "../modules/auth/passwordPolicy";
import { apiErrorMessage } from "../features/b2b/walletTopup";

/** Shown in place of the app while the signed-in account still has an administrator-issued temporary password. */
export const ChangePasswordPage = (): JSX.Element => {
  const { user, refreshProfile, logout } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const policyError = next ? passwordPolicyError(next) : null;
  const mismatch = confirm.length > 0 && confirm !== next;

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
        className="w-full max-w-md space-y-4 rounded-xl border border-border bg-card p-6 shadow-lg"
        aria-labelledby="change-password-title"
      >
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-primary" aria-hidden />
          <h1 id="change-password-title" className="text-lg font-semibold">
            Set your own password
          </h1>
        </div>
        <p className="text-sm text-muted-foreground">
          {user?.email ? <strong className="text-foreground">{user.email}</strong> : "Your account"} is using a
          temporary password issued by your laboratory administrator. Choose a new password to continue.
        </p>
        <label className="block space-y-1">
          <span className="text-sm font-medium">Temporary password</span>
          <input
            type="password"
            className="input w-full"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            required
          />
        </label>
        <div className="space-y-1">
          <label className="block space-y-1">
            <span className="text-sm font-medium">New password</span>
            <input
              type="password"
              className="input w-full"
              autoComplete="new-password"
              maxLength={PASSWORD_MAX_LENGTH}
              value={next}
              onChange={(e) => setNext(e.target.value)}
              aria-describedby="new-password-hint"
              aria-invalid={Boolean(policyError)}
              required
            />
          </label>
          <span id="new-password-hint" className={`block text-xs ${policyError ? "text-medical-rose" : "text-muted-foreground"}`}>
            {policyError ?? PASSWORD_RULE_TEXT}
          </span>
        </div>
        <label className="block space-y-1">
          <span className="text-sm font-medium">Confirm new password</span>
          <input
            type="password"
            className="input w-full"
            autoComplete="new-password"
            maxLength={PASSWORD_MAX_LENGTH}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            aria-invalid={mismatch}
            required
          />
          {mismatch && <span className="block text-xs text-medical-rose">Passwords do not match</span>}
        </label>
        {error && (
          <p className="text-sm text-medical-rose" role="alert">
            {error}
          </p>
        )}
        <div className="flex items-center justify-between gap-2">
          <button type="button" className="btn btn-ghost" onClick={() => void logout()}>
            Sign out
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || !current || Boolean(policyError) || !next || mismatch}
            data-testid="change-password-submit"
          >
            {busy ? "Saving…" : "Save password"}
          </button>
        </div>
      </form>
    </main>
  );
};
