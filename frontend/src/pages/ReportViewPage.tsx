import { FormEvent, useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { FileText, ShieldCheck } from "lucide-react";
import { env } from "../utils/env";
import { formatDateTime } from "../utils/dateFormat";

type LinkMeta = {
  orderNumber: string;
  factor: "MOBILE_LAST4" | "DOB" | "NONE";
};

type UnlockedReport = {
  orderNumber: string;
  patientName: string;
  pdfUrl: string;
  expiresAt: string;
};

export const ReportViewPage = (): JSX.Element => {
  const { passcode } = useParams<{ passcode: string }>();
  const [searchParams] = useSearchParams();
  const lab = searchParams.get("lab") ?? "";
  const [meta, setMeta] = useState<LinkMeta | null>(null);
  const [unlocked, setUnlocked] = useState<UnlockedReport | null>(null);
  const [answer, setAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const apiBase = `${env.apiUrl.replace(/\/$/, "")}/api/reports/view/${encodeURIComponent(passcode ?? "")}`;
  const query = lab ? `?lab=${encodeURIComponent(lab)}` : "";

  useEffect(() => {
    if (!passcode) return;
    void (async () => {
      try {
        const res = await fetch(`${apiBase}${query}`);
        const json = (await res.json()) as { success?: boolean; data?: LinkMeta; message?: string };
        if (!res.ok || !json.success || !json.data) {
          setError(json.message ?? "Report link is invalid or expired.");
          return;
        }
        setMeta(json.data);
      } catch {
        setError("Unable to load report. Please contact the lab.");
      }
    })();
  }, [apiBase, query, passcode]);

  const onUnlock = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!meta) return;
    setSubmitting(true);
    setError("");
    try {
      const body = meta.factor === "DOB" ? { dob: answer.trim() } : { mobileLast4: answer.trim() };
      const res = await fetch(`${apiBase}/unlock${query}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const json = (await res.json()) as { success?: boolean; data?: UnlockedReport; message?: string };
      if (!res.ok || !json.success || !json.data) {
        setError(json.message ?? "Verification failed.");
        return;
      }
      setUnlocked(json.data);
    } catch {
      setError("Unable to verify. Please try again later.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="page-shell flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="card w-full max-w-lg text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-cyan-500/10 text-cyan-600">
          <ShieldCheck size={28} aria-hidden />
        </div>
        <h1 className="page-title mb-2">Your lab report</h1>
        {error ? <p className="status-error">{error}</p> : null}
        {!error && !meta ? <p className="text-muted">Loading secure report…</p> : null}

        {meta && !unlocked ? (
          meta.factor === "NONE" ? (
            <p className="text-muted">Online access is not available for this report. Please contact the lab.</p>
          ) : (
            <form onSubmit={(e) => void onUnlock(e)} className="space-y-3">
              <p className="text-sm text-muted">Order {meta.orderNumber}</p>
              <label className="block text-left text-sm">
                {meta.factor === "DOB"
                  ? "Enter the patient's date of birth"
                  : "Enter the last 4 digits of the mobile number registered at the lab"}
                <input
                  className="input mt-1 w-full"
                  type={meta.factor === "DOB" ? "date" : "text"}
                  inputMode={meta.factor === "DOB" ? undefined : "numeric"}
                  pattern={meta.factor === "DOB" ? undefined : "\\d{4}"}
                  maxLength={meta.factor === "DOB" ? 10 : 4}
                  autoComplete="off"
                  required
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                />
              </label>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? "Verifying…" : "View report"}
              </button>
            </form>
          )
        ) : null}

        {unlocked ? (
          <>
            <p className="page-subtitle mb-1">{unlocked.patientName}</p>
            <p className="text-sm text-muted mb-6">Order {unlocked.orderNumber}</p>
            <a href={unlocked.pdfUrl} target="_blank" rel="noreferrer" className="btn btn-primary inline-flex items-center gap-2">
              <FileText size={16} aria-hidden />
              Download NABL PDF report
            </a>
            <p className="text-xs text-muted mt-3">
              This download link expires at {formatDateTime(unlocked.expiresAt)}.
            </p>
          </>
        ) : null}
      </div>
    </section>
  );
};
