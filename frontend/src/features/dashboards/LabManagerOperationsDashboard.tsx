import { AlertTriangle, FlaskConical, Truck, UserRound } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useDashboardRealtime, useLisQueries } from "./useDashboardRealtime";
import { lisDashboardApi } from "./dashboard.service";
import { formatDateTime } from "../../utils/dateFormat";

const STAGE_LABELS: Record<string, string> = {
  BOOKED: "Booked",
  SAMPLE_COLLECTED: "Collected",
  IN_TRANSIT: "In transit",
  RECEIVED_IN_LAB: "In lab",
  PROCESSING: "Processing",
  TECHNICIAN_APPROVED: "Tech approved",
  PATHOLOGIST_VERIFIED: "Verified",
  REPORT_SENT: "Report sent"
};

export const LabManagerOperationsDashboard = (): JSX.Element => {
  const { pipeline } = useLisQueries();
  useDashboardRealtime(["dash-pipeline"]);

  const data = pipeline.data;
  const stages = data?.stages ?? [];
  const alerts = data?.criticalAlerts ?? [];
  const phleb = data?.phlebotomists ?? [];
  const overdue = useQuery({
    queryKey: ["tat-overdue"],
    queryFn: () => lisDashboardApi.tatOverdue(),
    refetchInterval: 30_000
  });

  return (
    <section className="page-shell dash-shell">
      <div className="page-head">
        <h1 className="page-title">Lab operations</h1>
        <p className="page-subtitle">Live sample pipeline, critical panic alerts, and phlebotomist activity.</p>
      </div>

      <div className="pipeline-grid">
        {stages.map((s) => (
          <article key={s.stage} className="pipeline-card">
            <div className="pipeline-stage">{STAGE_LABELS[s.stage] ?? s.stage}</div>
            <div className="pipeline-count">{s.count}</div>
          </article>
        ))}
      </div>

      <div className={`card critical-widget ${alerts.length ? "critical-widget--active" : ""}`}>
        <div className="critical-widget-head">
          <AlertTriangle size={22} />
          <h2 className="card-title" style={{ margin: 0 }}>
            Critical / panic alerts
          </h2>
        </div>
        {alerts.length === 0 ? (
          <p className="text-muted">No open critical values in draft/processing/tech-approved queues.</p>
        ) : (
          <ul className="critical-list">
            {alerts.map((a) => (
              <li key={`${a.labResultId}-${a.parameterName}`}>
                <strong>
                  {a.patientName} · {a.orderNumber}
                </strong>
                <span>
                  {a.parameterName} = {a.value ?? "—"} ·{" "}
                  <Link to="/pathologist">open pathologist queue</Link>
                </span>
                <span className="text-muted">{formatDateTime(a.flaggedAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="card">
        <h2 className="card-title">Overdue turnaround</h2>
        <p className="text-muted">
          Tests still open after the promised hours. Default SLA is {overdue.data?.slaHours ?? "—"} hours from collection.
        </p>
        {overdue.isLoading ? <p className="text-muted">Checking open tests…</p> : null}
        {overdue.error ? <p className="status-error">Could not load the overdue list.</p> : null}
        {(overdue.data?.orders.length ?? 0) === 0 && !overdue.isLoading && !overdue.error ? (
          <p className="text-muted">No collected tests are past their turnaround time.</p>
        ) : null}
        {(overdue.data?.orders.length ?? 0) > 0 ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Patient</th>
                  <th>Test</th>
                  <th>Hours open</th>
                  <th>SLA</th>
                </tr>
              </thead>
              <tbody>
                {overdue.data?.orders.map((row) => (
                  <tr key={`${row.orderId}-${row.testName}`}>
                    <td>
                      <Link to={`/lab-results?orderId=${row.orderId}`}>{row.orderNumber}</Link>
                    </td>
                    <td>{row.patientName}</td>
                    <td>{row.testName}</td>
                    <td>{row.hoursOpen}</td>
                    <td>{row.slaHours}h</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      <div className="dash-charts">
        <div className="card table-scroll">
          <h2 className="card-title">
            <Truck size={18} style={{ verticalAlign: "middle", marginRight: 6 }} />
            Phlebotomist live tracking (24h)
          </h2>
          <table className="data-table">
            <thead>
              <tr>
                <th>Collector</th>
                <th>Collections</th>
                <th>Last activity</th>
              </tr>
            </thead>
            <tbody>
              {phleb.length === 0 ? (
                <tr>
                  <td colSpan={3} className="text-muted">
                    No collections logged today.
                  </td>
                </tr>
              ) : (
                phleb.map((p) => (
                  <tr key={p.userId}>
                    <td>
                      <UserRound size={14} style={{ marginRight: 4 }} />
                      {p.name || p.userId}
                    </td>
                    <td>{p.activeCollections}</td>
                    <td>{p.lastCollectedAt ? formatDateTime(p.lastCollectedAt) : "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h2 className="card-title">
            <FlaskConical size={18} style={{ verticalAlign: "middle", marginRight: 6 }} />
            Ops tips
          </h2>
          <ul className="text-muted">
            <li>Pipeline counters update automatically when sample or result status changes.</li>
            <li>Critical rows flash until acknowledged on Result entry.</li>
            <li>Turnaround time is measured from sample collection to pathologist sign-off.</li>
          </ul>
        </div>
      </div>
    </section>
  );
};
