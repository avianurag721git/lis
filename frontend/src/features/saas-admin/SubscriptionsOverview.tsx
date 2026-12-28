import { useQuery } from "@tanstack/react-query";
import { CreditCard, Calendar, CheckCircle2, AlertCircle, Clock } from "lucide-react";
import { saasAdminApi, SubscriptionRow } from "./saasAdmin.service";
import { formatDate } from "../../utils/dateFormat";

export const SubscriptionsOverview = (): JSX.Element => {
  const { data: subscriptions = [], isLoading, error, refetch } = useQuery({
    queryKey: ["saas-subscriptions"],
    queryFn: () => saasAdminApi.listSubscriptions()
  });

  if (isLoading) {
    return <div className="p-8 text-center text-sm text-foreground-muted">Loading subscriptions…</div>;
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-500">
        Failed to load subscriptions.{" "}
        <button type="button" onClick={() => void refetch()} className="font-semibold underline">
          Retry
        </button>
      </div>
    );
  }

  const planPricing: Record<string, number> = {
    STARTER: 99,
    PRO: 299,
    ENTERPRISE: 799
  };

  const totalMrr = subscriptions
    .filter((s) => s.status === "ACTIVE" || s.status === "TRIALING")
    .reduce((sum, s) => sum + (planPricing[s.plan] ?? 0), 0);

  return (
    <div className="space-y-6">
      {/* Financial Snapshot */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="glass-card flex items-center gap-4 !p-5">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-500">
            <CreditCard size={24} />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-foreground-muted">Monthly Revenue (MRR)</p>
            <p className="text-2xl font-bold tracking-tight text-foreground">${totalMrr.toLocaleString()}</p>
          </div>
        </div>

        <div className="glass-card flex items-center gap-4 !p-5">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-medical-cyan/10 text-medical-cyan">
            <CheckCircle2 size={24} />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-foreground-muted">Active Subscriptions</p>
            <p className="text-2xl font-bold tracking-tight text-foreground">
              {subscriptions.filter((s) => s.status === "ACTIVE").length}
            </p>
          </div>
        </div>

        <div className="glass-card flex items-center gap-4 !p-5">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/10 text-amber-500">
            <Clock size={24} />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-foreground-muted">Average Revenue / Lab</p>
            <p className="text-2xl font-bold tracking-tight text-foreground">
              ${subscriptions.length ? Math.round(totalMrr / subscriptions.length) : 0}/mo
            </p>
          </div>
        </div>
      </div>

      {/* Subscriptions Table */}
      <div className="rounded-xl border border-border bg-card overflow-hidden shadow-sm">
        <div className="border-b border-border bg-canvas-subtle/40 px-5 py-4">
          <h3 className="text-sm font-semibold text-foreground">Subscriber Billing & Renewal Cycles</h3>
          <p className="text-xs text-foreground-muted">Active commercial plans, recurring tariffs, and renewal schedules.</p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-canvas-subtle/20 text-xs font-semibold uppercase tracking-wider text-foreground-muted">
                <th className="px-5 py-3.5">Laboratory Tenant</th>
                <th className="px-5 py-3.5">Plan Tier</th>
                <th className="px-5 py-3.5">Tariff</th>
                <th className="px-5 py-3.5">Billing Status</th>
                <th className="px-5 py-3.5">Current Period Ends</th>
                <th className="px-5 py-3.5">Auto-Renew</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {subscriptions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-sm text-foreground-muted">
                    No active subscriber billing entries recorded.
                  </td>
                </tr>
              ) : (
                subscriptions.map((sub) => {
                  const endsAt = sub.currentPeriodEnd ? formatDate(sub.currentPeriodEnd) : "Perpetual";
                  const tariff = planPricing[sub.plan] ?? 0;
                  return (
                    <tr key={sub.id} className="hover:bg-canvas-subtle/30 transition-colors">
                      <td className="px-5 py-4 font-semibold text-foreground">
                        {sub.tenantName}
                        <span className="block text-xs font-mono font-normal text-foreground-muted">{sub.tenantId}</span>
                      </td>
                      <td className="px-5 py-4">
                        <span className="inline-flex items-center rounded-md bg-medical-cyan/10 px-2.5 py-1 text-xs font-semibold text-medical-cyan border border-medical-cyan/20">
                          {sub.plan}
                        </span>
                      </td>
                      <td className="px-5 py-4 font-medium text-foreground">
                        ${tariff} <span className="text-xs text-foreground-muted font-normal">/ mo</span>
                      </td>
                      <td className="px-5 py-4">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            sub.status === "ACTIVE"
                              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                              : "bg-amber-500/10 text-amber-600 border border-amber-500/20"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              sub.status === "ACTIVE" ? "bg-emerald-500" : "bg-amber-500"
                            }`}
                          />
                          {sub.status}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-xs font-medium text-foreground-muted flex items-center gap-1.5 pt-5">
                        <Calendar size={13} className="text-foreground-muted/70" />
                        {endsAt}
                      </td>
                      <td className="px-5 py-4 text-xs">
                        {sub.cancelAtPeriodEnd ? (
                          <span className="text-amber-500 font-medium">Cancels at end</span>
                        ) : (
                          <span className="text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                            <CheckCircle2 size={13} /> Active
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

