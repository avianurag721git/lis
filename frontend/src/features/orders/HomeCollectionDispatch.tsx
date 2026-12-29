import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ordersApi } from "./orders.service";
import { formatDateTime } from "../../utils/dateFormat";

export const HomeCollectionDispatch = (): JSX.Element => {
  const qc = useQueryClient();
  const [filter, setFilter] = useState("");
  const [msg, setMsg] = useState("");

  const orders = useQuery({
    queryKey: ["home-collection"],
    queryFn: () => ordersApi.homeCollection(),
    refetchInterval: 20_000
  });
  const collectors = useQuery({
    queryKey: ["home-collectors"],
    queryFn: () => ordersApi.collectors()
  });

  const assign = useMutation({
    mutationFn: (input: { orderId: string; phlebotomistUserId: string | null }) =>
      ordersApi.assignCollector(input.orderId, { phlebotomistUserId: input.phlebotomistUserId }),
    onSuccess: async () => {
      setMsg("Collector updated.");
      await qc.invalidateQueries({ queryKey: ["home-collection"] });
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      setMsg(err.response?.data?.message ?? "Could not assign that collector.");
    }
  });

  const cancel = useMutation({
    mutationFn: (orderId: string) => ordersApi.cancelVisit(orderId, "Cancelled from dispatch board"),
    onSuccess: async () => {
      setMsg("Visit cancelled.");
      await qc.invalidateQueries({ queryKey: ["home-collection"] });
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      setMsg(err.response?.data?.message ?? "Could not cancel that visit.");
    }
  });

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (orders.data ?? []).filter((row) => {
      if (!q) return true;
      return [row.patientName, row.order.orderNumber, row.collectionAddress, row.patientPhone, row.order.assignedPhlebotomistName]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q));
    });
  }, [filter, orders.data]);

  const unassigned = (orders.data ?? []).filter((row) => !row.order.assignedPhlebotomistId).length;

  return (
    <section className="page-shell">
      <div className="page-head">
        <h1 className="page-title">Home collection dispatch</h1>
        <p className="page-subtitle">
          Assign a collector, check the visit address, and cancel a booking that should not go out.
        </p>
      </div>
      <div className="card">
        <p className="text-muted">
          {orders.data?.length ?? 0} open visits · {unassigned} still unassigned
        </p>
        <input
          className="form-control"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Search patient, order, address, or collector"
          aria-label="Search home collection visits"
        />
        {msg ? <p className="text-muted">{msg}</p> : null}
      </div>
      {orders.isLoading ? <p className="text-muted">Loading visits…</p> : null}
      {orders.error ? <p className="status-error">Could not load home-collection visits.</p> : null}
      {rows.length === 0 && !orders.isLoading ? <p className="text-muted">No open home-collection visits.</p> : null}
      {rows.map((row) => (
        <article className="card" key={row.order.id}>
          <h2 className="card-title">{row.patientName}</h2>
          <p className="text-muted">
            {row.order.orderNumber} · {row.patientPhone ?? "no phone"} · {row.order.paymentStatus}
            <br />
            {row.collectionAddress || "No address on the order"}
            <br />
            {row.order.preferredCollectionTime
              ? `Preferred ${formatDateTime(row.order.preferredCollectionTime)}`
              : "No preferred time"}
          </p>
          <label className="form-label">
            Collector
            <select
              className="form-control"
              value={row.order.assignedPhlebotomistId ?? ""}
              onChange={(e) =>
                assign.mutate({
                  orderId: row.order.id,
                  phlebotomistUserId: e.target.value || null
                })
              }
            >
              <option value="">Unassigned</option>
              {(collectors.data ?? []).map((collector) => (
                <option key={collector.id} value={collector.id}>
                  {collector.name}
                </option>
              ))}
            </select>
          </label>
          <p className="text-muted">
            Tubes: {row.samples.map((sample) => `${sample.barcode} (${sample.status})`).join(", ") || "none"}
          </p>
          <button type="button" className="btn" disabled={cancel.isPending} onClick={() => cancel.mutate(row.order.id)}>
            Cancel visit
          </button>
        </article>
      ))}
    </section>
  );
};
