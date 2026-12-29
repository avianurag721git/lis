import { FormEvent, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History, PackagePlus, Pencil, Power, Search, X } from "lucide-react";
import {
  catalogApi,
  CatalogTestRow,
  Department,
  PriceHistoryEntry
} from "../../modules/catalog/catalog.service";
import { ONBOARDING_QUERY_KEY } from "../../modules/tenant/onboarding.service";
import { apiErrorMessage } from "../b2b/walletTopup";
import { formatRupees, parseRupeesToMinor } from "../../utils/money";
import { formatDateTime } from "../../utils/dateFormat";

const PAGE_SIZE = 20;

const rupees = formatRupees;

const inputCls =
  "w-full rounded-lg border border-border bg-canvas-subtle/60 px-3 py-2 text-sm text-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/35 disabled:opacity-50";

type EditState = { test: CatalogTestRow; price: string; reason: string; tat: string; interpretation: string; error: string };

export const CatalogTestsManager = ({ departments }: { departments: Department[] }): JSX.Element => {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [status, setStatus] = useState<"active" | "inactive" | "all">("all");
  const [page, setPage] = useState(1);
  const [edit, setEdit] = useState<EditState | null>(null);
  const [historyFor, setHistoryFor] = useState<CatalogTestRow | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQ(q.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [q]);

  const listKey = ["catalog-tests", debouncedQ, departmentId, status, page] as const;
  const { data, isLoading, isError, error } = useQuery({
    queryKey: listKey,
    queryFn: () =>
      catalogApi.searchTests({
        ...(debouncedQ ? { q: debouncedQ } : {}),
        ...(departmentId ? { departmentId } : {}),
        status,
        page,
        pageSize: PAGE_SIZE
      }),
    placeholderData: keepPreviousData
  });

  const { data: totals } = useQuery({
    queryKey: ["catalog-tests", "totals"],
    queryFn: () => catalogApi.searchTests({ status: "all", page: 1, pageSize: 5 })
  });

  const refresh = async (): Promise<void> => {
    await qc.invalidateQueries({ queryKey: ["catalog-tests"] });
    await qc.invalidateQueries({ queryKey: ONBOARDING_QUERY_KEY });
  };

  const starter = useMutation({
    mutationFn: () => catalogApi.installStarterCatalog(),
    onSuccess: async (r) => {
      setNotice({
        kind: "ok",
        text: `Report catalog: ${r.testsCreated} test(s) added, ${r.parametersCreated} parameter(s) added, ${r.testsUpdated ?? 0} test(s) completed. Review ranges and prices before booking.`
      });
      await refresh();
    },
    onError: async (e) => {
      setNotice({
        kind: "error",
        text: `${apiErrorMessage(e, "Could not install the report catalog.")} The list below shows what is installed. Installing again realigns the sample-report panels.`
      });
      await refresh();
    }
  });

  const toggle = useMutation({
    mutationFn: (t: CatalogTestRow) => catalogApi.updateTest(t.id, { isActive: !t.isActive }),
    onSuccess: async (_r, t) => {
      setNotice({ kind: "ok", text: `${t.name} ${t.isActive ? "deactivated — it can no longer be booked" : "activated"}.` });
      await refresh();
    },
    onError: (e) => setNotice({ kind: "error", text: apiErrorMessage(e, "Could not change test status.") })
  });

  const saveEdit = useMutation({
    mutationFn: async (s: EditState) => {
      const priceMinor = parseRupeesToMinor(s.price);
      if (priceMinor == null) throw new Error("Enter a valid price in rupees, e.g. 350 or 350.50");
      const tat = s.tat.trim() === "" ? null : Number(s.tat);
      if (tat != null && (!Number.isInteger(tat) || tat < 1 || tat > 2160)) {
        throw new Error("Turnaround must be a whole number of hours between 1 and 2160");
      }
      if (priceMinor !== s.test.priceMinor && s.test.priceMinor > 0 && !s.reason.trim()) {
        throw new Error("Give a reason for changing an existing price");
      }
      return catalogApi.updateTest(s.test.id, {
        priceMinor,
        turnaroundHours: tat,
        interpretation: s.interpretation.trim() || null,
        ...(s.reason.trim() ? { priceChangeReason: s.reason.trim() } : {})
      });
    },
    onSuccess: async (_r, s) => {
      setEdit(null);
      setNotice({ kind: "ok", text: `${s.test.name} updated. Existing bills keep the price they were booked at.` });
      await refresh();
    },
    onError: (e) => setEdit((prev) => (prev ? { ...prev, error: apiErrorMessage(e, "Save failed.") } : prev))
  });

  const history = useQuery({
    queryKey: ["catalog-price-history", historyFor?.id],
    queryFn: () => catalogApi.priceHistory(historyFor!.id),
    enabled: Boolean(historyFor)
  });

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const catalogEmpty = totals?.total === 0;
  const unpriced = items.filter((t) => t.isActive && t.priceMinor <= 0).length;

  const onSubmitEdit = (e: FormEvent): void => {
    e.preventDefault();
    if (edit) saveEdit.mutate(edit);
  };

  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-4" data-testid="catalog-tests-manager">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold">Tests in your catalog</h2>
          <p className="text-xs text-muted-foreground">
            Search, price and activate tests. Only active tests with a price can be booked.
          </p>
        </div>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-canvas-subtle/80 px-3 py-2 text-sm font-medium text-foreground shadow-sm hover:bg-canvas-subtle disabled:opacity-50"
          onClick={() => starter.mutate()}
          disabled={starter.isPending}
          data-testid="install-starter-catalog"
        >
          <PackagePlus className="h-4 w-4" aria-hidden />
          {starter.isPending ? "Installing…" : "Install report catalog"}
        </button>
      </div>

      {catalogEmpty && (
        <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm" role="status">
          Your catalog is empty. Create departments and tests below, or install the report catalog
          (CBC, LFT, KFT, lipid, thyroid, random sugar, electrolytes, blood group, Widal and related tests)
          with the parameters, methods and reference ranges used on production reports. Review ranges and prices before use.
        </div>
      )}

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

      <div className="grid gap-2 sm:grid-cols-[1fr_200px_160px]">
        <label className="relative block">
          <span className="sr-only">Search tests by name or code</span>
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
          <input
            className={`${inputCls} pl-9`}
            placeholder="Search by name or code"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            data-testid="catalog-search"
          />
        </label>
        <label className="block">
          <span className="sr-only">Filter by department</span>
          <select
            className={inputCls}
            value={departmentId}
            onChange={(e) => {
              setDepartmentId(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="sr-only">Filter by status</span>
          <select
            className={inputCls}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as typeof status);
              setPage(1);
            }}
            data-testid="catalog-status-filter"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </label>
      </div>

      {unpriced > 0 && (
        <p className="text-xs text-amber-700 dark:text-amber-400" role="status">
          {unpriced} active test(s) on this page have no price and cannot be booked yet.
        </p>
      )}

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm" data-testid="catalog-tests-table">
          <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2">Test</th>
              <th className="px-3 py-2">Department</th>
              <th className="px-3 py-2">Sample</th>
              <th className="px-3 py-2 text-right">Parameters</th>
              <th className="px-3 py-2 text-right">Price</th>
              <th className="px-3 py-2">TAT</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {isLoading ? (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">
                  Loading tests…
                </td>
              </tr>
            ) : isError ? (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-medical-rose" role="alert">
                  {apiErrorMessage(error, "Could not load tests.")}
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">
                  No tests match these filters.
                </td>
              </tr>
            ) : (
              items.map((t) => (
                <tr key={t.id} data-testid={`catalog-row-${t.code ?? t.id}`} className={t.isActive ? "" : "opacity-60"}>
                  <td className="px-3 py-2">
                    <div className="font-medium">{t.name}</div>
                    {t.code && <div className="font-mono text-[11px] text-muted-foreground">{t.code}</div>}
                  </td>
                  <td className="px-3 py-2">{t.departmentName}</td>
                  <td className="px-3 py-2 text-xs">
                    {t.sampleType} · {t.tubeColor}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {t.parameterCount === 0 ? <span className="text-amber-700">0</span> : t.parameterCount}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums" data-testid="catalog-row-price">
                    {t.priceMinor > 0 ? rupees(t.priceMinor) : <span className="text-amber-700">Not set</span>}
                  </td>
                  <td className="px-3 py-2 text-xs">{t.turnaroundHours ? `${t.turnaroundHours} h` : "—"}</td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        t.isActive ? "bg-medical-emerald/15 text-medical-emerald" : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {t.isActive ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        className="rounded p-1.5 hover:bg-muted"
                        aria-label={`Edit price and turnaround for ${t.name}`}
                        title="Edit price / TAT"
                        onClick={() =>
                          setEdit({
                            test: t,
                            price: t.priceMinor > 0 ? (t.priceMinor / 100).toFixed(2) : "",
                            reason: "",
                            tat: t.turnaroundHours ? String(t.turnaroundHours) : "",
                            interpretation: t.interpretation ?? "",
                            error: ""
                          })
                        }
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        className="rounded p-1.5 hover:bg-muted"
                        aria-label={`Price history for ${t.name}`}
                        title="Price history"
                        onClick={() => setHistoryFor(t)}
                      >
                        <History className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        className="rounded p-1.5 hover:bg-muted disabled:opacity-40"
                        aria-label={`${t.isActive ? "Deactivate" : "Activate"} ${t.name}`}
                        title={t.isActive ? "Deactivate" : "Activate"}
                        disabled={toggle.isPending}
                        onClick={() => {
                          if (
                            !t.isActive ||
                            window.confirm(`Deactivate ${t.name}? It will no longer be bookable. Existing orders are unaffected.`)
                          ) {
                            toggle.mutate(t);
                          }
                        }}
                      >
                        <Power className="h-3.5 w-3.5" />
                      </button>
                      <Link
                        to={`/settings/test-studio?departmentId=${t.departmentId}&testId=${t.id}`}
                        className="rounded px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10"
                      >
                        Parameters
                      </Link>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          {total} test(s) · page {page} of {pageCount}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            className="rounded border border-border px-2 py-1 disabled:opacity-40"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Previous
          </button>
          <button
            type="button"
            className="rounded border border-border px-2 py-1 disabled:opacity-40"
            disabled={page >= pageCount}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </button>
        </div>
      </div>

      {edit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="edit-test-title">
          <form onSubmit={onSubmitEdit} className="w-full max-w-md space-y-3 rounded-xl border border-border bg-card p-5 shadow-xl">
            <h3 id="edit-test-title" className="text-base font-semibold">
              {edit.test.name}
            </h3>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Price (₹)</span>
              <input
                className={inputCls}
                inputMode="decimal"
                value={edit.price}
                onChange={(e) => setEdit({ ...edit, price: e.target.value, error: "" })}
                placeholder="e.g. 350"
                autoFocus
                data-testid="edit-test-price"
              />
            </label>
            {edit.test.priceMinor > 0 && (
              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Reason for price change (required when changing)</span>
                <input
                  className={inputCls}
                  value={edit.reason}
                  maxLength={200}
                  onChange={(e) => setEdit({ ...edit, reason: e.target.value, error: "" })}
                  placeholder="e.g. Annual revision"
                  data-testid="edit-test-reason"
                />
              </label>
            )}
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Turnaround time (hours, optional)</span>
              <input
                className={inputCls}
                inputMode="numeric"
                value={edit.tat}
                onChange={(e) => setEdit({ ...edit, tat: e.target.value, error: "" })}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Report interpretation</span>
              <textarea
                className={inputCls}
                rows={4}
                maxLength={4000}
                value={edit.interpretation}
                onChange={(e) => setEdit({ ...edit, interpretation: e.target.value, error: "" })}
                placeholder="Printed after this test on the report"
              />
            </label>
            <p className="text-[11px] text-muted-foreground">
              Price changes apply to new bookings only. Bills already issued keep their original price.
            </p>
            {edit.error && (
              <p className="text-sm text-medical-rose" role="alert">
                {edit.error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" className="rounded-lg border border-border px-3 py-2 text-sm" onClick={() => setEdit(null)}>
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
                disabled={saveEdit.isPending}
                data-testid="edit-test-save"
              >
                {saveEdit.isPending ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </div>
      )}

      {historyFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="price-history-title">
          <div className="w-full max-w-lg space-y-3 rounded-xl border border-border bg-card p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 id="price-history-title" className="text-base font-semibold">
                Price history — {historyFor.name}
              </h3>
              <button type="button" aria-label="Close price history" onClick={() => setHistoryFor(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            {history.isLoading ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : (history.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No price changes recorded.</p>
            ) : (
              <table className="w-full text-sm" data-testid="price-history-table">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-1">When</th>
                    <th className="py-1">From</th>
                    <th className="py-1">To</th>
                    <th className="py-1">By</th>
                    <th className="py-1">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(history.data ?? []).map((h: PriceHistoryEntry) => (
                    <tr key={h.id}>
                      <td className="py-1 text-xs">{formatDateTime(h.changedAt)}</td>
                      <td className="py-1">{rupees(h.oldPriceMinor)}</td>
                      <td className="py-1">{rupees(h.newPriceMinor)}</td>
                      <td className="py-1 text-xs">{h.changedByName ?? "—"}</td>
                      <td className="py-1 text-xs">{h.reason ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
