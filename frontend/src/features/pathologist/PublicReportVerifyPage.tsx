import { ChangeEvent, useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { CheckCircle2, ShieldAlert, ShieldCheck } from "lucide-react";
import { env } from "../../utils/env";
import { formatDateTime } from "../../utils/dateFormat";

type VerifyResult = {
  valid: boolean;
  orderId: string;
  labName?: string;
  labLogoUrl?: string;
  orderNumber?: string;
  reportDate?: string;
  version?: number;
  status?: "CURRENT" | "SUPERSEDED";
  preliminary?: boolean;
  pdfSha256?: string;
};

type HashCheck = "idle" | "checking" | "match" | "mismatch" | "error";

const sha256Hex = async (file: File): Promise<string> => {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
};

export const PublicReportVerifyPage = (): JSX.Element => {
  const { orderId = "" } = useParams();
  const [params] = useSearchParams();
  const token = params.get("t") ?? "";
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [hashCheck, setHashCheck] = useState<HashCheck>("idle");

  useEffect(() => {
    if (!orderId || !token) {
      setLoading(false);
      setResult({ valid: false, orderId });
      return;
    }
    void fetch(`${env.apiUrl}/api/reports/verify-public/${encodeURIComponent(orderId)}?t=${encodeURIComponent(token)}`)
      .then(async (res) => {
        const json = (await res.json()) as { success?: boolean; data?: VerifyResult; message?: string };
        if (!res.ok || !json.data) throw new Error(json.message ?? "Verification failed");
        setResult(json.data);
      })
      .catch((err: Error) => setError(err.message || "Unable to verify"))
      .finally(() => setLoading(false));
  }, [orderId, token]);

  const onPdfSelected = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    if (!file || !result?.pdfSha256) return;
    setHashCheck("checking");
    try {
      const hex = await sha256Hex(file);
      setHashCheck(hex === result.pdfSha256.toLowerCase() ? "match" : "mismatch");
    } catch {
      setHashCheck("error");
    }
  };

  return (
    <main className="verify-page">
      <div className="verify-card">
        <div className="verify-brand" data-testid="verify-lab-name">
          {result?.valid && result.labLogoUrl ? (
            <img src={result.labLogoUrl} alt="" style={{ height: 28, marginRight: 8, verticalAlign: "middle" }} />
          ) : null}
          {result?.valid && result.labName ? `${result.labName} · Report authenticity` : "Report authenticity"}
        </div>
        <h1>Public verification</h1>
        <p className="text-muted">
          {result?.valid && result.labName
            ? `Confirm this report was issued by ${result.labName}.`
            : "Confirm this report was issued by the laboratory."}
        </p>

        {loading ? <p>Checking report…</p> : null}
        {error ? (
          <div className="verify-status verify-status--bad">
            <ShieldAlert size={28} />
            <div>
              <strong>Could not verify</strong>
              <p>{error}</p>
            </div>
          </div>
        ) : null}

        {result ? (
          result.valid ? (
            <div className={`verify-status ${result.preliminary ? "verify-status--bad" : "verify-status--ok"}`}>
              {result.preliminary ? <ShieldAlert size={28} /> : <ShieldCheck size={28} />}
              <div>
                <strong>
                  {result.preliminary
                    ? "Preliminary report — not a final result"
                    : result.status === "SUPERSEDED"
                      ? "Issued by the lab — a newer version exists"
                      : "Issued by the lab — current version"}
                </strong>
                <p>
                  <CheckCircle2 size={14} style={{ verticalAlign: "middle" }} /> The QR code matches a report version
                  issued by the laboratory LIS. To confirm the PDF you hold was not altered, check it below.
                </p>
                <ul className="verify-meta">
                  <li>
                    <span>Order</span>
                    <strong>{result.orderNumber ?? result.orderId}</strong>
                  </li>
                  <li>
                    <span>Report issued</span>
                    <strong>{result.reportDate ? formatDateTime(result.reportDate) : "—"}</strong>
                  </li>
                  <li>
                    <span>Version</span>
                    <strong>
                      {result.version ?? "—"}
                      {result.status === "SUPERSEDED" ? " (superseded)" : ""}
                    </strong>
                  </li>
                </ul>
                {result.pdfSha256 ? (
                  <div className="verify-hash">
                    <label>
                      <span>Check your PDF file (processed on this device, not uploaded)</span>
                      <input type="file" accept="application/pdf" onChange={(e) => void onPdfSelected(e)} />
                    </label>
                    {hashCheck === "checking" ? <p>Computing fingerprint…</p> : null}
                    {hashCheck === "match" ? (
                      <p>
                        <strong>File matches</strong> the issued report exactly.
                      </p>
                    ) : null}
                    {hashCheck === "mismatch" ? (
                      <p>
                        <strong>File does NOT match</strong> this report version. Do not trust this document.
                      </p>
                    ) : null}
                    {hashCheck === "error" ? <p>Could not read the selected file.</p> : null}
                  </div>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="verify-status verify-status--bad">
              <ShieldAlert size={28} />
              <div>
                <strong>Not verified</strong>
                <p>The verification code is missing, invalid or unknown. Do not trust this document.</p>
              </div>
            </div>
          )
        ) : null}
      </div>
    </main>
  );
};
