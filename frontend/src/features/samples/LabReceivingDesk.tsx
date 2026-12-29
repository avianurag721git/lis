import { FormEvent, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, FlaskConical } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { labAudio } from "../../lib/audio";
import { samplesApi, type SampleListItem } from "./samples.service";
import type { SampleDto } from "../orders/orders.service";
import { connectRealtime, requestedRealtimeTenant } from "../../services/realtime";
import { useTenant } from "../../modules/tenant/tenant.context";
import { OrderPipelineTracker } from "../../components/OrderPipelineTracker";
import { formatDateTime } from "../../utils/dateFormat";

const actionLabel = (action: string): string => {
  switch (action) {
    case "COLLECTED":
      return "Collected";
    case "RECEIVED_AND_PROCESSING":
      return "Received in lab · Processing started";
    case "ALREADY_IN_LAB":
      return "Already in lab";
    default:
      return action;
  }
};

export const LabReceivingDesk = (): JSX.Element => {
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [barcode, setBarcode] = useState("");
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectionReason, setRejectionReason] = useState("");
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const [activeOrderId, setActiveOrderId] = useState("");
  const [recollectedIds, setRecollectedIds] = useState<Set<string>>(() => new Set());
  const [queueFilter, setQueueFilter] = useState("");

  const { data: samples = [] } = useQuery({
    queryKey: ["samples-desk"],
    queryFn: () => samplesApi.list(),
    refetchInterval: 20000
  });

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!tenantId) return;
    const socket = connectRealtime((s) => s.emit("join-tenant", requestedRealtimeTenant()));
    socket.on("sample:updated", (payload: { data?: { sample?: SampleDto } }) => {
      const sample = payload?.data?.sample;
      if (!sample) return;
      qc.setQueryData<SampleListItem[]>(["samples-desk"], (prev = []) => {
        const idx = prev.findIndex((s) => s.id === sample.id);
        if (idx === -1) return [sample, ...prev];
        const next = [...prev];
        next[idx] = sample;
        return next;
      });
    });
    socket.on("lab-result:queue-update", () => {
      void qc.invalidateQueries({ queryKey: ["lab-results-pending"] });
    });
    return () => {
      socket.disconnect();
    };
  }, [tenantId, qc]);

  const scanMutation = useMutation({
    mutationFn: async (input: { barcode: string; accept: boolean; rejectionReason?: string }) => {
      if (input.accept) {
        return samplesApi.rapidScan({ barcode: input.barcode });
      }
      const sample = await samplesApi.receive({
        barcode: input.barcode,
        accept: false,
        rejectionReason: input.rejectionReason ?? null
      });
      return { sample, action: "REJECTED" as const, pipeline: null, labResultsActivated: 0 };
    },
    onSuccess: async (result) => {
      const sample = result.sample;
      const ok = sample.status !== "REJECTED";
      if (ok) labAudio.success();
      else labAudio.error();
      setFlash({
        ok,
        text:
          result.action === "REJECTED"
            ? `${sample.barcode} → REJECTED`
            : `${sample.barcode} → ${actionLabel(result.action)}${result.labResultsActivated ? ` · ${result.labResultsActivated} test(s) queued` : ""}`
      });
      setActiveOrderId(sample.orderId);
      setBarcode("");
      setRejectionReason("");
      setRejectMode(false);
      await qc.invalidateQueries({ queryKey: ["samples-desk"] });
      await qc.invalidateQueries({ queryKey: ["lab-results-pending"] });
      if (sample.orderId) {
        await qc.invalidateQueries({ queryKey: ["order-pipeline", sample.orderId] });
      }
      inputRef.current?.focus();
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      labAudio.error();
      const msg = err?.response?.data?.message ?? "Scan failed";
      setFlash({ ok: false, text: String(msg) });
      setBarcode("");
      inputRef.current?.focus();
    }
  });

  const recollectMutation = useMutation({
    mutationFn: (sampleId: string) => samplesApi.recollect(sampleId),
    onSuccess: async (result) => {
      setRecollectedIds((prev) => new Set(prev).add(result.previousSample.id));
      setFlash({ ok: true, text: `${result.previousSample.barcode} → recollect as ${result.sample.barcode}` });
      setActiveOrderId(result.sample.orderId);
      await qc.invalidateQueries({ queryKey: ["samples-desk"] });
      await qc.invalidateQueries({ queryKey: ["order-pipeline", result.sample.orderId] });
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      setFlash({ ok: false, text: String(err?.response?.data?.message ?? "Recollection failed") });
    }
  });

  const onSubmit = (e: FormEvent): void => {
    e.preventDefault();
    if (!barcode.trim()) return;
    scanMutation.mutate({
      barcode: barcode.trim(),
      accept: !rejectMode,
      ...(rejectMode ? { rejectionReason } : {})
    });
  };

  const rejectedOpen = samples.filter(
    (sample) => sample.status === "REJECTED" && !sample.replacedBySampleId && !recollectedIds.has(sample.id)
  );
  const recent = samples
    .filter((sample) => {
      const q = queueFilter.trim().toLowerCase();
      if (!q) return true;
      return [sample.barcode, sample.status, sample.sampleType, sample.tubeColor].some((value) =>
        String(value).toLowerCase().includes(q)
      );
    })
    .slice(0, 80);

  return (
    <section className="page-shell">
      <div className="page-head">
        <h1 className="page-title">Lab receiving desk</h1>
        <p className="page-subtitle">
          Rapid scan: pending tubes are collected on first scan, received and queued for result entry on second scan.
        </p>
      </div>

      {activeOrderId ? <OrderPipelineTracker orderId={activeOrderId} className="mb-4" /> : null}

      <div className="card">
        <form onSubmit={onSubmit}>
          <label className="form-label">
            Barcode scanner
            <input
              ref={inputRef}
              value={barcode}
              onChange={(e) => {
                if (e.target.value.length > barcode.length) labAudio.blip();
                setBarcode(e.target.value);
              }}
              placeholder="Scan BAR10091… then Enter"
              autoFocus
              style={{ fontSize: 20, letterSpacing: 1 }}
            />
          </label>
          <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8 }}>
            <input type="checkbox" checked={rejectMode} onChange={(e) => setRejectMode(e.target.checked)} />
            Reject mode
          </label>
          {rejectMode ? (
            <input
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder="Rejection reason"
              required
              style={{ width: "100%", marginTop: 8 }}
            />
          ) : null}
          <button type="submit" style={{ marginTop: 12 }} disabled={scanMutation.isPending}>
            {rejectMode ? "Reject sample" : "Rapid scan"}
          </button>
        </form>
        {flash ? (
          <div className={`${flash.ok ? "status-ok" : "status-error"} flex items-center justify-between gap-3 mt-3`}>
            <span>{flash.text}</span>
            {flash.ok && activeOrderId ? (
              <button
                type="button"
                onClick={() => navigate(`/lab-results?orderId=${activeOrderId}`)}
                className="btn btn-sm btn-primary inline-flex items-center gap-1.5 ml-auto text-xs py-1 px-3 shadow-sm"
              >
                <FlaskConical size={13} />
                <span>Enter Results in Grid</span>
                <ArrowRight size={13} />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {rejectedOpen.length > 0 ? (
        <div className="card">
          <h2 className="card-title">Recollection needed</h2>
          <p className="text-muted">These tubes were rejected and still need a replacement draw.</p>
          {rejectedOpen.map((sample) => (
            <div key={sample.id} className="flex items-center justify-between gap-3" style={{ marginTop: 8 }}>
              <span>
                <code>{sample.barcode}</code> · {sample.rejectionReason || "Rejected"}
              </span>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={recollectMutation.isPending}
                onClick={() => recollectMutation.mutate(sample.id)}
              >
                Create replacement tube
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <div className="card">
        <h2 className="card-title">Live sample grid</h2>
        <input
          className="form-control"
          value={queueFilter}
          onChange={(e) => setQueueFilter(e.target.value)}
          placeholder="Search barcode, tube, or status"
          aria-label="Search receiving queue"
          style={{ marginBottom: 12 }}
        />
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Barcode</th>
                <th>Tube</th>
                <th>Status</th>
                <th>Updated</th>
                <th className="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((s) => (
                <tr key={s.id}>
                  <td>
                    <code>{s.barcode}</code>
                  </td>
                  <td>
                    {s.tubeColor} / {s.sampleType}
                  </td>
                  <td>{s.status}</td>
                  <td>{formatDateTime(s.updatedAt)}</td>
                  <td className="text-right">
                    {s.status === "REJECTED" && !s.replacedBySampleId && !recollectedIds.has(s.id) ? (
                      <button
                        type="button"
                        onClick={() => recollectMutation.mutate(s.id)}
                        disabled={recollectMutation.isPending}
                        className="btn btn-sm btn-primary text-xs py-0.5 px-2 mr-1"
                        title="Create a new tube for the same order and tests"
                      >
                        Recollect
                      </button>
                    ) : null}
                    {s.orderId ? (
                      <button
                        type="button"
                        onClick={() => navigate(`/lab-results?orderId=${s.orderId}`)}
                        className="btn btn-sm btn-secondary text-xs inline-flex items-center gap-1 py-0.5 px-2"
                        title="Open in Result Entry Grid"
                      >
                        <FlaskConical size={11} />
                        <span>Results</span>
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
