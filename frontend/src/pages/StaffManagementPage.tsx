import { FormEvent, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound, Pencil, Power, Search, UserPlus, Users, X } from "lucide-react";
import { STAFF_ROLES, StaffRole, TenantStaffUser, usersService } from "../modules/users/users.service";
import { ONBOARDING_QUERY_KEY } from "../modules/tenant/onboarding.service";
import { useAuth } from "../modules/auth/auth.context";
import { normalizeRole } from "../modules/auth/permissions";
import { formatRoleLabel } from "../utils/roleLabels";
import { apiErrorMessage } from "../features/b2b/walletTopup";

const STAFF_QUERY_KEY = ["tenant-staff"] as const;

const ROLE_HELP: Record<StaffRole, string> = {
  LAB_MANAGER: "Full lab administration: settings, catalog, staff, billing and reports",
  RECEPTIONIST: "Patient registration, order booking and billing",
  PHLEBOTOMIST: "Sample collection",
  LAB_TECH: "Sample receiving and result entry",
  PATHOLOGIST: "Result review, approval and report signing"
};

const inputCls =
  "w-full rounded-lg border border-border bg-canvas-subtle/60 px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/35";

type Credential = { email: string; temporaryPassword: string; context: "created" | "reset" };

export const StaffManagementPage = (): JSX.Element => {
  const qc = useQueryClient();
  const { user: me } = useAuth();
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(true);
  const [form, setForm] = useState<{ name: string; email: string; role: StaffRole }>({
    name: "",
    email: "",
    role: "RECEPTIONIST"
  });
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [credential, setCredential] = useState<Credential | null>(null);
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState<{ user: TenantStaffUser; name: string; role: StaffRole; error: string } | null>(null);

  const { data: users = [], isLoading, isError, error } = useQuery({
    queryKey: STAFF_QUERY_KEY,
    queryFn: () => usersService.listStaff()
  });

  const refresh = async (): Promise<void> => {
    await qc.invalidateQueries({ queryKey: STAFF_QUERY_KEY });
    await qc.invalidateQueries({ queryKey: ONBOARDING_QUERY_KEY });
  };

  const create = useMutation({
    mutationFn: () => usersService.createStaff({ name: form.name.trim(), email: form.email.trim(), role: form.role }),
    onSuccess: async (r) => {
      setCredential({ email: r.user.email, temporaryPassword: r.temporaryPassword, context: "created" });
      setCopied(false);
      setForm({ name: "", email: "", role: form.role });
      setFormError("");
      await refresh();
    },
    onError: (e) => setFormError(apiErrorMessage(e, "Could not add staff member."))
  });

  const update = useMutation({
    mutationFn: (s: NonNullable<typeof editing>) =>
      usersService.updateStaff(s.user.id, {
        ...(s.name.trim() !== s.user.name ? { name: s.name.trim() } : {}),
        ...(s.role !== normalizeRole(s.user.role) ? { role: s.role } : {})
      }),
    onSuccess: async (u) => {
      setEditing(null);
      setNotice({ kind: "ok", text: `${u.name} updated.` });
      await refresh();
    },
    onError: (e) => setEditing((prev) => (prev ? { ...prev, error: apiErrorMessage(e, "Update failed.") } : prev))
  });

  const toggleActive = useMutation({
    mutationFn: (u: TenantStaffUser) => usersService.setActive(u.id, !u.isActive),
    onSuccess: async (u) => {
      setNotice({
        kind: "ok",
        text: u.isActive ? `${u.name} can sign in again.` : `${u.name} deactivated and signed out of all devices.`
      });
      await refresh();
    },
    onError: (e) => setNotice({ kind: "error", text: apiErrorMessage(e, "Could not change account status.") })
  });

  const reset = useMutation({
    mutationFn: (u: TenantStaffUser) => usersService.resetPassword(u.id).then((r) => ({ ...r, email: u.email })),
    onSuccess: async (r) => {
      setCredential({ email: r.email, temporaryPassword: r.temporaryPassword, context: "reset" });
      setCopied(false);
      await refresh();
    },
    onError: (e) => setNotice({ kind: "error", text: apiErrorMessage(e, "Could not reset password.") })
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users
      .filter((u) => showInactive || u.isActive)
      .filter(
        (u) =>
          !q ||
          u.name.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          formatRoleLabel(u.role).toLowerCase().includes(q)
      );
  }, [users, search, showInactive]);

  const onCreate = (e: FormEvent): void => {
    e.preventDefault();
    if (form.name.trim().length < 2) {
      setFormError("Enter the staff member's full name");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setFormError("Enter a valid email address");
      return;
    }
    setFormError("");
    create.mutate();
  };

  const copyCredential = async (): Promise<void> => {
    if (!credential) return;
    try {
      await navigator.clipboard.writeText(credential.temporaryPassword);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const activeCount = users.filter((u) => u.isActive).length;

  return (
    <section className="page-shell space-y-6">
      <div className="page-head">
        <h1 className="page-title flex items-center gap-2.5">
          <Users className="h-6 w-6 text-primary" aria-hidden />
          Staff &amp; roles
        </h1>
        <p className="page-subtitle mt-1">
          Add the people who work in your lab and give each one a role. New accounts get a one-time temporary
          password that must be changed at first sign-in. Fine-grained permissions are on the{" "}
          <Link to="/settings/permissions" className="text-primary underline">
            permissions page
          </Link>
          .
        </p>
      </div>

      {notice && (
        <div
          role={notice.kind === "error" ? "alert" : "status"}
          className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
            notice.kind === "error"
              ? "border-medical-rose/30 bg-medical-rose/10 text-medical-rose"
              : "border-medical-emerald/30 bg-medical-emerald/10 text-medical-emerald"
          }`}
        >
          <span className="flex-1">{notice.text}</span>
          <button type="button" aria-label="Dismiss message" onClick={() => setNotice(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <form onSubmit={onCreate} className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-3" aria-labelledby="add-staff-title">
        <h2 id="add-staff-title" className="text-base font-semibold flex items-center gap-2">
          <UserPlus className="h-4 w-4 text-primary" aria-hidden />
          Add staff member
        </h2>
        <div className="grid gap-3 md:grid-cols-[1fr_1fr_220px_auto] md:items-end">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Full name</span>
            <input
              className={inputCls}
              value={form.name}
              maxLength={100}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              data-testid="staff-name"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Work email (used to sign in)</span>
            <input
              type="email"
              className={inputCls}
              value={form.email}
              maxLength={160}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              data-testid="staff-email"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Role</span>
            <select
              className={inputCls}
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as StaffRole })}
              data-testid="staff-role"
            >
              {STAFF_ROLES.map((r) => (
                <option key={r} value={r}>
                  {formatRoleLabel(r)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            disabled={create.isPending}
            data-testid="staff-create"
          >
            {create.isPending ? "Adding…" : "Add staff"}
          </button>
        </div>
        <p className="text-xs text-muted-foreground">{ROLE_HELP[form.role]}</p>
        {formError && (
          <p className="text-sm text-medical-rose" role="alert">
            {formError}
          </p>
        )}
      </form>

      <div className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-semibold">
            Team ({activeCount} active of {users.length})
          </h2>
          <div className="flex items-center gap-3">
            <label className="relative block">
              <span className="sr-only">Search staff</span>
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
              <input className={`${inputCls} pl-9`} placeholder="Search name, email, role" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
            <label className="flex items-center gap-1.5 text-xs">
              <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
              Show inactive
            </label>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm" data-testid="staff-table">
            <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Email</th>
                <th className="px-3 py-2">Role</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                    Loading staff…
                  </td>
                </tr>
              ) : isError ? (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-medical-rose" role="alert">
                    {apiErrorMessage(error, "Could not load staff.")}
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                    No staff match.
                  </td>
                </tr>
              ) : (
                filtered.map((u) => {
                  const isMe = u.id === me?.userId;
                  return (
                    <tr key={u.id} className={u.isActive ? "" : "opacity-60"} data-testid={`staff-row-${u.email}`}>
                      <td className="px-3 py-2 font-medium">
                        {u.name}
                        {isMe && <span className="ml-1 text-xs text-muted-foreground">(you)</span>}
                      </td>
                      <td className="px-3 py-2">{u.email}</td>
                      <td className="px-3 py-2">{formatRoleLabel(u.role)}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            u.isActive ? "bg-medical-emerald/15 text-medical-emerald" : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {u.isActive ? "Active" : "Inactive"}
                        </span>
                        {u.isActive && u.mustChangePassword && (
                          <span className="ml-1 text-[11px] text-amber-700">awaiting first sign-in</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            className="rounded p-1.5 hover:bg-muted"
                            aria-label={`Edit ${u.name}`}
                            title="Edit name / role"
                            onClick={() =>
                              setEditing({
                                user: u,
                                name: u.name,
                                role: (STAFF_ROLES as readonly string[]).includes(normalizeRole(u.role))
                                  ? (normalizeRole(u.role) as StaffRole)
                                  : "RECEPTIONIST",
                                error: ""
                              })
                            }
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            className="rounded p-1.5 hover:bg-muted disabled:opacity-40"
                            aria-label={`Reset password for ${u.name}`}
                            title="Issue a new temporary password"
                            disabled={!u.isActive || isMe || reset.isPending}
                            onClick={() => {
                              if (window.confirm(`Issue a new temporary password for ${u.email}? They will be signed out everywhere.`)) {
                                reset.mutate(u);
                              }
                            }}
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            className="rounded p-1.5 hover:bg-muted disabled:opacity-40"
                            aria-label={`${u.isActive ? "Deactivate" : "Activate"} ${u.name}`}
                            title={isMe ? "You cannot deactivate yourself" : u.isActive ? "Deactivate" : "Activate"}
                            disabled={isMe || toggleActive.isPending}
                            onClick={() => {
                              if (
                                !u.isActive ||
                                window.confirm(
                                  `Deactivate ${u.name}? They will be signed out and cannot sign in. Their past work and signatures stay on record.`
                                )
                              ) {
                                toggleActive.mutate(u);
                              }
                            }}
                            data-testid={`staff-toggle-${u.email}`}
                          >
                            <Power className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {credential && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="credential-title">
          <div className="w-full max-w-md space-y-3 rounded-xl border border-border bg-card p-5 shadow-xl">
            <h3 id="credential-title" className="text-base font-semibold">
              {credential.context === "created" ? "Staff account created" : "Temporary password issued"}
            </h3>
            <p className="text-sm">
              Give this temporary password to <strong>{credential.email}</strong> in person or over a secure
              channel. It is shown <strong>only once</strong> and is not stored in readable form. They must choose a
              new password at first sign-in.
            </p>
            <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2">
              <code className="flex-1 select-all font-mono text-base tracking-wider" data-testid="temporary-password">
                {credential.temporaryPassword}
              </code>
              <button type="button" className="rounded p-1.5 hover:bg-muted" aria-label="Copy temporary password" onClick={() => void copyCredential()}>
                <Copy className="h-4 w-4" />
              </button>
            </div>
            {copied && <p className="text-xs text-medical-emerald">Copied to clipboard.</p>}
            <div className="flex justify-end">
              <button
                type="button"
                className="rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
                onClick={() => setCredential(null)}
                data-testid="credential-done"
              >
                I have shared it securely
              </button>
            </div>
          </div>
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="edit-staff-title">
          <form
            className="w-full max-w-md space-y-3 rounded-xl border border-border bg-card p-5 shadow-xl"
            onSubmit={(e) => {
              e.preventDefault();
              update.mutate(editing);
            }}
          >
            <h3 id="edit-staff-title" className="text-base font-semibold">
              Edit {editing.user.email}
            </h3>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Full name</span>
              <input className={inputCls} value={editing.name} maxLength={100} onChange={(e) => setEditing({ ...editing, name: e.target.value, error: "" })} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Role</span>
              <select
                className={inputCls}
                value={editing.role}
                onChange={(e) => setEditing({ ...editing, role: e.target.value as StaffRole, error: "" })}
              >
                {STAFF_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {formatRoleLabel(r)}
                  </option>
                ))}
              </select>
              <span className="block text-xs text-muted-foreground">
                Changing the role resets custom permissions to the new role&apos;s defaults.
              </span>
            </label>
            {editing.error && (
              <p className="text-sm text-medical-rose" role="alert">
                {editing.error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" className="rounded-lg border border-border px-3 py-2 text-sm" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
                disabled={
                  update.isPending ||
                  editing.name.trim().length < 2 ||
                  (editing.name.trim() === editing.user.name && editing.role === normalizeRole(editing.user.role))
                }
              >
                {update.isPending ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
};
