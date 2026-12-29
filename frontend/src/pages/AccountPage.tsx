import { useEffect, useState } from "react";
import { getUserProfile, UserProfile } from "../services/user.service";
import { formatRoleLabel } from "../utils/roleLabels";
import { normalizeRole } from "../modules/auth/permissions";
import { useAuth } from "../modules/auth/auth.context";
import { httpClient } from "../services/http";
import { formatDateTime } from "../utils/dateFormat";

type MyReport = {
  orderId: string;
  orderNumber: string;
  patientName: string;
  patientCode: string;
  orderedAt: string;
  reportAt: string | null;
  hasPdf: boolean;
  viewUrl: string | null;
  passcode: string | null;
  status?: string;
  collectionType?: string;
};

export const AccountPage = (): JSX.Element => {
  const { user } = useAuth();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [error, setError] = useState<string>("");
  const [reports, setReports] = useState<MyReport[]>([]);
  const [reportsError, setReportsError] = useState("");
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [claimPasscode, setClaimPasscode] = useState("");
  const [claimFactor, setClaimFactor] = useState("");
  const [claimMessage, setClaimMessage] = useState("");
  const [claiming, setClaiming] = useState(false);

  const effectiveRole = profile?.role ?? user?.role ?? "PATIENT";
  const isPatient = normalizeRole(effectiveRole) === "PATIENT";
  const canSeePortal =
    isPatient ||
    normalizeRole(effectiveRole) === "LAB_MANAGER" ||
    normalizeRole(effectiveRole) === "SUPER_ADMIN";

  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        const p = await getUserProfile();
        setProfile(p);
      } catch {
        if (user) {
          setProfile({
            userId: user.userId,
            email: user.email,
            role: user.role,
            ...(user.name ? { name: user.name } : {})
          });
        } else {
          setError("Unable to load profile.");
        }
      }
    };
    void load();
  }, [user]);

  useEffect(() => {
    if (!canSeePortal) return;

    const loadReports = async (): Promise<void> => {
      setReportsLoading(true);
      setReportsError("");
      try {
        const { data } = await httpClient.get<{ success: true; data: { reports: MyReport[] } }>(
          "/api/reports/my"
        );
        setReports(data.data.reports ?? []);
      } catch {
        setReports([]);
        setReportsError(
          isPatient
            ? "Could not load your reports. Please try again."
            : "Could not load patient-portal report list."
        );
      } finally {
        setReportsLoading(false);
      }
    };
    void loadReports();
  }, [canSeePortal, isPatient, reloadKey]);

  const claimRecord = async (): Promise<void> => {
    const raw = claimPasscode.trim();
    const passcode = raw.includes("/") ? (raw.split("?")[0]?.split("/").pop() ?? "") : raw;
    const factor = claimFactor.trim();
    if (!passcode || !factor) {
      setClaimMessage("Enter the report code (or link) and your mobile last 4 digits or date of birth.");
      return;
    }
    setClaiming(true);
    setClaimMessage("");
    try {
      const body = /^\d{4}$/.test(factor) ? { mobileLast4: factor } : { dob: factor };
      await httpClient.post(`/api/reports/my/claim/${encodeURIComponent(passcode)}`, body);
      setClaimPasscode("");
      setClaimFactor("");
      setClaimMessage("Your patient record is now linked to this account.");
      setReloadKey((k) => k + 1);
    } catch (err) {
      const message = (err as { response?: { data?: { message?: string } } }).response?.data?.message;
      setClaimMessage(message ?? "Could not link this report. Check the code and details.");
    } finally {
      setClaiming(false);
    }
  };

  return (
    <section className="page-shell">
      <div className="page-head">
        <h1 className="page-title">{isPatient ? "My reports" : "Account"}</h1>
        <p className="page-subtitle">
          {isPatient
            ? "View reports linked to your account, or open a passcode link from the lab."
            : "Your account details and access level."}
        </p>
      </div>

      <div className="card">
        <h2 className="card-title">Profile</h2>
        {error ? <p className="text-error">{error}</p> : null}
        {profile || user ? (
          <dl className="kv-grid">
            <dt>User ID</dt>
            <dd>
              <code className="mono">{profile?.userId ?? user?.userId}</code>
            </dd>
            <dt>Email</dt>
            <dd>{profile?.email ?? user?.email}</dd>
            <dt>Role</dt>
            <dd>
              <span className="badge badge-role">{formatRoleLabel(effectiveRole)}</span>
            </dd>
          </dl>
        ) : !error ? (
          <p className="text-muted">Loading…</p>
        ) : null}
      </div>

      {canSeePortal ? (
        <div className="card" style={{ marginTop: 16 }}>
          <h2 className="card-title">Reports</h2>
          <p className="text-muted" style={{ fontSize: 13 }}>
            Only patient records linked to this account are shown. The lab can link your record, or you can link it
            yourself with the report code from your WhatsApp/SMS link.
          </p>
          {reportsLoading ? <p className="text-muted">Loading reports…</p> : null}
          {reportsError && reports.length === 0 ? <p className="text-muted">{reportsError}</p> : null}
          {!reportsLoading && !reportsError && reports.length === 0 ? (
            <p className="text-muted">No reports are linked to your account yet.</p>
          ) : null}
          {isPatient ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", margin: "12px 0" }}>
              <input
                className="input"
                placeholder="Report code or link"
                value={claimPasscode}
                onChange={(e) => setClaimPasscode(e.target.value)}
                style={{ minWidth: 260 }}
                aria-label="Report code or link"
              />
              <input
                className="input"
                placeholder="Mobile last 4 digits or DOB (YYYY-MM-DD)"
                value={claimFactor}
                onChange={(e) => setClaimFactor(e.target.value)}
                style={{ minWidth: 260 }}
                aria-label="Mobile last 4 digits or date of birth"
              />
              <button type="button" className="btn btn-primary" disabled={claiming} onClick={() => void claimRecord()}>
                {claiming ? "Linking…" : "Link my record"}
              </button>
              {claimMessage ? <span className="text-muted">{claimMessage}</span> : null}
            </div>
          ) : null}
          {reports.length > 0 ? (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Patient</th>
                    <th>Status</th>
                    <th>Ordered</th>
                    <th>Report</th>
                  </tr>
                </thead>
                <tbody>
                  {reports.map((r) => (
                    <tr key={r.orderId}>
                      <td>
                        <code className="mono">{r.orderNumber}</code>
                      </td>
                      <td>
                        {r.patientName}{" "}
                        <span className="text-muted">({r.patientCode})</span>
                      </td>
                      <td>{r.status ?? "—"}</td>
                      <td>{r.orderedAt ? formatDateTime(r.orderedAt) : "—"}</td>
                      <td>
                        {r.viewUrl ? (
                          <a href={r.viewUrl}>Open report</a>
                        ) : r.hasPdf ? (
                          "PDF on file"
                        ) : (
                          "Pending"
                        )}
                        {r.collectionType === "HOME_COLLECTION" ? (
                          <>
                            {" · "}
                            <a href={`/track-phleb/${r.orderId}`}>Track collector</a>
                          </>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
};
