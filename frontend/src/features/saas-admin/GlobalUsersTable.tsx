import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Building2,
  Mail,
  RefreshCw,
  Search,
  Shield,
  UserCheck,
  Users
} from "lucide-react";
import { saasAdminApi, GlobalUserRow } from "./saasAdmin.service";
import { formatDate } from "../../utils/dateFormat";

const ROLE_BADGE_STYLES: Record<string, string> = {
  SUPER_ADMIN: "bg-purple-500/15 text-purple-400 border-purple-500/30",
  LAB_MANAGER: "bg-blue-500/15 text-blue-400 border-blue-500/30",
  PATHOLOGIST: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  TECHNICIAN: "bg-cyan-500/15 text-cyan-400 border-cyan-500/30",
  PHLEBOTOMIST: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  RECEPTIONIST: "bg-indigo-500/15 text-indigo-400 border-indigo-500/30",
  BILLING_CLERK: "bg-teal-500/15 text-teal-400 border-teal-500/30",
  B2B_FRANCHISEE: "bg-orange-500/15 text-orange-400 border-orange-500/30",
  PATIENT: "bg-gray-500/15 text-gray-400 border-gray-500/30"
};

export const GlobalUsersTable = (): JSX.Element => {
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  const [tenantFilter, setTenantFilter] = useState<string>("ALL");

  const {
    data: users = [],
    isLoading,
    isRefetching,
    error,
    refetch
  } = useQuery({
    queryKey: ["saas-users"],
    queryFn: () => saasAdminApi.listUsers()
  });

  const uniqueTenants = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of users) {
      if (u.tenantId) {
        map.set(u.tenantId, u.tenantName || u.tenantId);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [users]);

  const uniqueRoles = useMemo(() => {
    const set = new Set<string>();
    for (const u of users) {
      if (u.role) set.add(u.role);
    }
    return Array.from(set).sort();
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      const matchesSearch =
        !q ||
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q) ||
        u.tenantName.toLowerCase().includes(q) ||
        u.tenantId.toLowerCase().includes(q);

      const matchesRole = roleFilter === "ALL" || u.role === roleFilter;
      const matchesTenant = tenantFilter === "ALL" || u.tenantId === tenantFilter;

      return matchesSearch && matchesRole && matchesTenant;
    });
  }, [users, search, roleFilter, tenantFilter]);

  return (
    <section className="space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            Global User Directory
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Cross-tenant user registry across all subscribed pathology facilities ({users.length} total users)
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refetch()}
          disabled={isLoading || isRefetching}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-border bg-card text-foreground hover:bg-muted transition-colors disabled:opacity-50 self-start sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefetching ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Filters Toolbar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xl border border-border bg-card/60">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            className="w-full rounded-lg border border-border bg-background pl-9 pr-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            placeholder="Search name, email, lab…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div>
          <select
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
          >
            <option value="ALL">All Roles ({uniqueRoles.length})</option>
            {uniqueRoles.map((r) => (
              <option key={r} value={r}>
                {r.replace(/_/g, " ")}
              </option>
            ))}
          </select>
        </div>

        <div>
          <select
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            value={tenantFilter}
            onChange={(e) => setTenantFilter(e.target.value)}
          >
            <option value="ALL">All Laboratories ({uniqueTenants.length})</option>
            {uniqueTenants.map(([id, name]) => (
              <option key={id} value={id}>
                {name} ({id})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Table */}
      {isLoading ? (
        <div className="p-8 text-center text-sm text-muted-foreground">
          Loading global users…
        </div>
      ) : error ? (
        <div className="p-4 rounded-lg bg-medical-rose/10 border border-medical-rose/20 text-medical-rose text-sm">
          Failed to load users list. Please try again.
        </div>
      ) : filteredUsers.length === 0 ? (
        <div className="p-8 text-center text-sm text-muted-foreground rounded-xl border border-dashed border-border bg-card/30">
          No users match the current filter criteria.
        </div>
      ) : (
        <div className="rounded-xl border border-border overflow-hidden bg-card shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 border-b border-border">
                <tr>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider text-muted-foreground">User Name</th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider text-muted-foreground">Email</th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider text-muted-foreground">Laboratory</th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider text-muted-foreground">Role</th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider text-muted-foreground">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredUsers.map((u) => {
                  const badgeClass =
                    ROLE_BADGE_STYLES[u.role] ?? "bg-muted text-muted-foreground border-border";
                  return (
                    <tr key={u.id} className="hover:bg-muted/20 transition-colors">
                      <td className="px-4 py-3 font-medium text-foreground flex items-center gap-2">
                        <div className="h-7 w-7 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-xs uppercase">
                          {u.name.charAt(0) || "U"}
                        </div>
                        <div>
                          <span>{u.name}</span>
                          <span className="block text-[10px] text-muted-foreground font-mono">{u.id.slice(0, 8)}…</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        <span className="flex items-center gap-1.5">
                          <Mail className="h-3 w-3 text-muted-foreground/70" />
                          {u.email}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <Building2 className="h-3 w-3 text-muted-foreground" />
                          <span className="font-medium text-foreground">{u.tenantName}</span>
                          <span className="text-[10px] text-muted-foreground font-mono">({u.tenantId})</span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${badgeClass}`}
                        >
                          {u.role === "SUPER_ADMIN" ? <Shield className="h-2.5 w-2.5" /> : <UserCheck className="h-2.5 w-2.5" />}
                          {u.role.replace(/_/g, " ")}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {u.createdAt ? formatDate(u.createdAt) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2.5 bg-muted/20 border-t border-border flex items-center justify-between text-[11px] text-muted-foreground">
            <span>
              Showing {filteredUsers.length} of {users.length} users
            </span>
            <span>
              {uniqueTenants.length} Labs active
            </span>
          </div>
        </div>
      )}
    </section>
  );
};

