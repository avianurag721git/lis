import React, { useEffect, useRef, useState } from "react";
import type { TenantBranding } from "./tenant.types";
import type { ReportLayoutConfig, ReportPatientFieldId } from "./reportLayout.types";
import { isFieldEnabled, sortedEnabled } from "./reportLayout.types";
import { ZoomIn, ZoomOut, RotateCcw, CheckCircle2, ShieldCheck, QrCode } from "lucide-react";

type Props = {
  branding: TenantBranding;
  labName: string;
  layout: ReportLayoutConfig;
};

const A4_WIDTH_PX = (210 * 96) / 25.4; // 210mm in CSS px (~793.7px)

export const ReportLivePreview = ({ branding, labName, layout }: Props): JSX.Element => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [fitWidth, setFitWidth] = useState<boolean>(true);
  const [scale, setScale] = useState<number>(0.55);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !fitWidth) return;

    let rafId = 0;
    const updateFitScale = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        // Subtract horizontal padding (24px-40px) so the full A4 width fits comfortably
        const available = Math.max(240, el.clientWidth - 32);
        const next = Math.min(1, Math.max(0.35, Number((available / A4_WIDTH_PX).toFixed(2))));
        setScale((prev) => (Math.abs(prev - next) >= 0.01 ? next : prev));
      });
    };

    updateFitScale();
    const ro = new ResizeObserver(updateFitScale);
    ro.observe(el);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [fitWidth]);

  const primary = branding.primaryColor || "#0b5cab";
  const secondary = branding.secondaryColor || "#b91c1c";
  const header = layout.header;
  const mode = header.layoutMode || "modern";
  const tableConfig = layout.table;

  // Sample patient dummy data for preview
  const samplePatient: Record<ReportPatientFieldId, { label: string; value: string; bold?: boolean }> = {
    patientName: { label: "Patient Name", value: "SMITH, JOHN (Yash M. Patel)", bold: true },
    dob: { label: "DOB", value: "12/05/1992" },
    ageGender: { label: "Age / Gender", value: "32 Yrs / Male" },
    patientId: { label: "Patient ID", value: "UHID-79028232" },
    labId: { label: "Lab ID / Order", value: "ORD-2026-9921" },
    status: { label: "Report Status", value: "Final / Verified" },
    referredBy: { label: "Ref. By", value: "Dr. Henry Slater, MD" },
    collectedAt: { label: "Sample Collected", value: "24/11/2026, 08:30" },
    receivedAt: { label: "Sample Received", value: "24/11/2026, 09:15" },
    reportedAt: { label: "Reported At", value: "24/11/2026, 11:45" },
    sampleQuality: { label: "Sample Quality", value: "Normal (Non-hemolyzed)" },
    phone: { label: "Contact No", value: "+91 98765 43210" }
  };

  const patientCols = layout.patient.columns === 2 ? 2 : 3;
  const colKeys = patientCols === 2 ? (["left", "right"] as const) : (["left", "middle", "right"] as const);

  // Grouped results matching the clinical reference images
  const sampleResults = [
    {
      department: "Biochemistry",
      specimen: "Serum (Blood)",
      method: "GOD-POD / Jaffe / ISE",
      testName: "Renal & Metabolic Profile",
      entries: [
        { name: "Blood Sugar Fasting", value: "302.0", flag: "H", unit: "mg/dL", ref: "70.0 - 100.0", method: "GOD-POD" },
        { name: "Blood Urea Nitrogen", value: "33.0", flag: "", unit: "mg/dL", ref: "8.0 - 45.0", method: "Urease-GLDH" },
        { name: "Serum Creatinine", value: "1.05", flag: "", unit: "mg/dL", ref: "0.40 - 1.40", method: "Enzymatic Jaffe" },
        { name: "Sodium (Na+)", value: "135.2", flag: "", unit: "mEq/L", ref: "135.0 - 146.0", method: "ISE Direct" },
        { name: "Potassium (K+)", value: "5.8", flag: "H", unit: "mEq/L", ref: "3.5 - 5.1", method: "ISE Direct" },
        { name: "Estimated GFR (CKD-EPI)", value: "94.2", flag: "", unit: "mL/min/1.73m²", ref: "> 90.0", method: "Calculated" }
      ]
    },
    {
      department: "Haematology",
      specimen: "Whole Blood EDTA",
      method: "Automated Cell Counter / Flow Cytometry",
      testName: "Complete Blood Count (CBC)",
      entries: [
        { name: "Hemoglobin (Hb)", value: "10.4", flag: "L", unit: "g/dL", ref: "13.0 - 17.0", method: "SLS Hemoglobin" },
        { name: "Total Leucocyte Count (WBC)", value: "6,100", flag: "", unit: "/cumm", ref: "4,000 - 11,000", method: "Flow Cytometry" },
        { name: "Mean Corpuscular Hgb (MCH)", value: "24.2", flag: "L", unit: "pg", ref: "27.0 - 32.0", method: "Calculated" },
        { name: "Platelet Count", value: "245,000", flag: "", unit: "/cumm", ref: "150,000 - 450,000", method: "Impedance" }
      ]
    }
  ];

  return (
    <div className="flex flex-col h-full bg-slate-900/40 rounded-2xl border border-slate-700/60 overflow-hidden shadow-2xl backdrop-blur-md">
      {/* Canvas Top Bar */}
      <div className="flex items-center justify-between px-4 py-2.5 bg-slate-800/80 border-b border-slate-700/60 text-xs">
        <div className="flex items-center gap-2 text-slate-300 font-medium">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <span>Interactive A4 Pathology Canvas</span>
          <span className="px-2 py-0.5 rounded-full bg-slate-700 text-slate-400 text-[10px] uppercase tracking-wider font-mono">
            {mode} letterhead
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFitWidth(true)}
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition ${
              fitWidth ? "bg-sky-500 text-slate-950 font-bold" : "bg-slate-700/60 text-slate-300 hover:bg-slate-700"
            }`}
            title="Fit Width"
          >
            Fit Width
          </button>
          <button
            type="button"
            onClick={() => {
              setFitWidth(false);
              setScale((s) => Math.max(0.35, Number((s - 0.05).toFixed(2))));
            }}
            className="p-1 rounded hover:bg-slate-700 text-slate-400 hover:text-white transition"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-slate-400 text-[11px] min-w-[38px] text-center">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => {
              setFitWidth(false);
              setScale((s) => Math.min(1.2, Number((s + 0.05).toFixed(2))));
            }}
            className="p-1 rounded hover:bg-slate-700 text-slate-400 hover:text-white transition"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setFitWidth(true)}
            className="p-1 rounded hover:bg-slate-700 text-slate-400 hover:text-white transition ml-0.5"
            title="Reset Zoom"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Canvas Scroll Area */}
      <div
        ref={scrollRef}
        style={{ scrollbarGutter: "stable" }}
        className="flex-1 overflow-auto p-3 sm:p-4 bg-slate-950/70"
      >
        <div
          style={{
            width: `${210 * scale}mm`,
            height: `${297 * scale}mm`
          }}
          className="relative mx-auto shrink-0 transition-all duration-150"
        >
          <div
            style={{
              transform: `scale(${scale})`,
              transformOrigin: "top left",
              width: "210mm",
              minHeight: "297mm",
              boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.08)"
            }}
            className="absolute top-0 left-0 bg-white text-slate-900 rounded-sm p-[12mm] transition-transform duration-150 font-sans text-[11px] leading-tight select-none"
          >
          {/* ============================================================== */}
          {/* HEADER SECTION (Driven by layoutMode)                           */}
          {/* ============================================================== */}

          {mode === "split" && (
            /* Ref: Workplace General 2-Column Corporate Split */
            <div className="border-b-2 pb-3 mb-3" style={{ borderColor: primary }}>
              <div className="grid grid-cols-2 gap-4 items-start">
                {/* Left Facility Letterhead */}
                <div className="border-r border-slate-300 pr-4 space-y-1">
                  <div className="flex items-center gap-2.5">
                    {branding.logoUrl ? (
                      <img src={branding.logoUrl} alt="Logo" className="h-10 max-w-[80px] object-contain" />
                    ) : (
                      <div
                        className="w-10 h-10 rounded font-bold flex items-center justify-center text-white text-base shadow"
                        style={{ backgroundColor: primary }}
                      >
                        {labName.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div>
                      <h2 className="text-base font-extrabold tracking-tight" style={{ color: primary }}>
                        {labName || "Workplace General Lab"}
                      </h2>
                      {branding.tagline && <p className="text-[10px] text-slate-500 font-medium">{branding.tagline}</p>}
                    </div>
                  </div>
                  {branding.labHeaderAddress && (
                    <p className="text-[9.5px] text-slate-600 leading-tight">{branding.labHeaderAddress}</p>
                  )}
                  {branding.phone && (
                    <p className="text-[9.5px] text-slate-600 font-mono">Tel: {branding.phone}</p>
                  )}
                  <p className="text-[10px] font-bold tracking-wider uppercase mt-1" style={{ color: primary }}>
                    {branding.medicalDirector || "MEDICAL DIRECTOR, LABORATORY"}
                  </p>
                  {/* Left Custom Fields */}
                  {header.customFields
                    .filter((f) => f.enabled && f.group === "left")
                    .map((f) => (
                      <p key={f.id} className="text-[9.5px] text-slate-700">
                        <strong className="text-slate-900">{f.label}:</strong> {f.value}
                      </p>
                    ))}
                </div>

                {/* Right Corporate / Summary Block */}
                <div className="pl-2 space-y-1 relative">
                  <div className="flex justify-between items-start">
                    <div className="space-y-0.5">
                      <p className="text-[10px] text-slate-500 font-medium uppercase tracking-wide">
                        PATIENT: <strong className="text-slate-900">SMITH, JOHN</strong>
                      </p>
                      <p className="text-[10px] text-slate-500 font-mono">
                        ACCOUNT: <strong className="text-slate-900">Q000064329527</strong>
                      </p>
                      {/* Right Custom Fields like MEC. REC. NO */}
                      {header.customFields
                        .filter((f) => f.enabled && f.group === "right")
                        .map((f) => (
                          <p key={f.id} className="text-[10px] font-mono">
                            <span className="font-bold text-rose-600 uppercase">{f.label}:</span>{" "}
                            <strong className="text-slate-900">{f.value}</strong>
                          </p>
                        ))}
                      <p className="text-[10px] text-slate-500">
                        ATTENDING DR.: <strong className="text-slate-900">SLATER, HENRY</strong>
                      </p>
                    </div>
                    {/* Barcode / QR */}
                    <div className="text-right">
                      <div className="w-12 h-12 bg-slate-100 rounded border border-slate-300 flex items-center justify-center p-1 shadow-inner">
                        <QrCode className="w-10 h-10 text-slate-800" />
                      </div>
                      <span className="text-[8px] text-slate-400 font-mono block mt-0.5">Scan to Verify</span>
                    </div>
                  </div>

                  {/* Bold Report Title */}
                  <div className="pt-2">
                    <h1
                      className="text-lg font-black tracking-wide uppercase"
                      style={{ color: primary }}
                    >
                      {header.reportTitle || "LABORATORY REPORT"}
                    </h1>
                  </div>
                </div>
              </div>
            </div>
          )}

          {mode === "modern" && (
            /* Ref: Drlogy Pathology Modern Branded Layout */
            <div className="border-b-2 pb-3 mb-3" style={{ borderColor: primary }}>
              <div className="flex items-center justify-between gap-4">
                {/* Left: Brand Logo + Facility Info */}
                <div className="flex items-center gap-3">
                  {branding.logoUrl ? (
                    <img src={branding.logoUrl} alt="Logo" className="h-12 max-w-[90px] object-contain shrink-0" />
                  ) : (
                    <div
                      className="w-12 h-12 rounded-lg font-extrabold flex items-center justify-center text-white text-lg shadow-md shrink-0"
                      style={{ backgroundColor: primary }}
                    >
                      {labName.slice(0, 2).toUpperCase()}
                    </div>
                  )}

                  <div className="space-y-0.5">
                    <h2 className="text-lg font-black tracking-tight" style={{ color: primary }}>
                      {labName || "DRLOGY PATHOLOGY LAB"}
                    </h2>
                    <p className="text-[10px] font-semibold text-slate-600 tracking-wide">
                      {branding.tagline || "Accurate | Caring | Instant"}
                    </p>
                    {branding.accreditationLine && (
                      <p className="text-[9px] text-slate-500">{branding.accreditationLine}</p>
                    )}
                    {(branding.showNablBadge || branding.showNabhBadge) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {branding.showNablBadge && (
                          <span
                            className="px-1.5 py-0.5 rounded text-[8.5px] font-bold text-white tracking-wider inline-flex items-center gap-1 shadow-sm"
                            style={{ backgroundColor: primary }}
                          >
                            <ShieldCheck className="w-2.5 h-2.5" /> NABL {branding.nablRegNo || "MC-2849"}
                          </span>
                        )}
                        {branding.showNabhBadge && (
                          <span
                            className="px-1.5 py-0.5 rounded text-[8.5px] font-bold text-white tracking-wider inline-flex items-center gap-1 shadow-sm"
                            style={{ backgroundColor: secondary }}
                          >
                            <CheckCircle2 className="w-2.5 h-2.5" /> NABH ACCREDITED
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: Contact & Portal Info */}
                <div className="text-right space-y-0.5 text-[9.5px] text-slate-600">
                  {branding.secondaryLogoUrl && (
                    <img
                      src={branding.secondaryLogoUrl}
                      alt="Partner"
                      className="h-7 max-w-[80px] object-contain ml-auto mb-1"
                    />
                  )}
                  {branding.phone && (
                    <p className="font-mono">
                      📞 <strong className="text-slate-800">{branding.phone}</strong>
                    </p>
                  )}
                  {branding.email && <p className="text-slate-600">✉ {branding.email}</p>}
                  {branding.website && (
                    <p className="font-mono font-medium" style={{ color: primary }}>
                      🌐 {branding.website}
                    </p>
                  )}
                </div>
              </div>

              {/* Bottom Address Bar */}
              {branding.labHeaderAddress && (
                <div className="mt-2 text-[9px] text-slate-500 pt-1 border-t border-slate-100 flex items-center justify-between">
                  <span>📍 {branding.labHeaderAddress}</span>
                  {header.customFields.length > 0 && (
                    <span className="font-medium text-slate-700">
                      {header.customFields
                        .filter((f) => f.enabled)
                        .map((f) => `${f.label}: ${f.value}`)
                        .join("  |  ")}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {mode === "classic" && (
            /* Classic Centered Layout */
            <div className="border-b border-slate-300 pb-3 mb-3 text-center relative">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  {branding.logoUrl ? (
                    <img src={branding.logoUrl} alt="Logo" className="h-10 max-w-[70px] object-contain" />
                  ) : (
                    <div
                      className="w-10 h-10 rounded font-bold flex items-center justify-center text-white text-sm"
                      style={{ backgroundColor: primary }}
                    >
                      {labName.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  {branding.showNablBadge && (
                    <span
                      className="px-1.5 py-0.5 rounded text-[8px] font-bold text-white"
                      style={{ backgroundColor: primary }}
                    >
                      NABL
                    </span>
                  )}
                </div>

                <div>
                  <h1 className="text-base font-black tracking-wider uppercase text-slate-900">{labName}</h1>
                  {branding.tagline && <p className="text-[10px] text-slate-500 italic">{branding.tagline}</p>}
                  {branding.accreditationLine && (
                    <p className="text-[9px] text-slate-600">{branding.accreditationLine}</p>
                  )}
                </div>

                <div className="text-right">
                  <span className="text-[9px] font-mono px-2 py-1 rounded bg-slate-100 border border-slate-300 text-slate-700 block">
                    FINAL REPORT
                  </span>
                  {branding.secondaryLogoUrl && (
                    <img
                      src={branding.secondaryLogoUrl}
                      alt="Partner"
                      className="h-6 max-w-[60px] object-contain mt-1 ml-auto"
                    />
                  )}
                </div>
              </div>

              {/* Centered Contact Line */}
              <p className="text-[9px] text-slate-600">
                {[branding.labHeaderAddress, branding.phone, branding.email, branding.website]
                  .filter(Boolean)
                  .join("  ·  ")}
              </p>
            </div>
          )}

          {/* ============================================================== */}
          {/* PATIENT DEMOGRAPHIC BOX (2 or 3 Columns)                        */}
          {/* ============================================================== */}
          <div className="rounded border border-slate-400 p-2 mb-3 bg-slate-50/50">
            <div className={`grid ${patientCols === 2 ? "grid-cols-2" : "grid-cols-3"} gap-x-4 gap-y-1 text-[9.5px]`}>
              {colKeys.map((colGroup) => {
                const groupFields = sortedEnabled(layout.patient.fields, colGroup);
                const extraMiddle =
                  patientCols === 2 && colGroup === "left"
                    ? sortedEnabled(layout.patient.fields, "middle")
                    : [];
                const allColFields = [...groupFields, ...extraMiddle];
                return (
                  <div key={colGroup} className="space-y-1">
                    {allColFields.map((field) => {
                      const data = samplePatient[field.id];
                      if (!data) return null;
                      return (
                        <div key={field.id} className="flex justify-between pr-2">
                          <span className="text-slate-500 font-medium">{data.label}:</span>
                          <span className={`text-slate-900 ${data.bold ? "font-bold text-slate-950" : ""}`}>
                            {data.value}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>

          {/* ============================================================== */}
          {/* TEST RESULTS TABLES (Kathmandu / Drlogy style)                  */}
          {/* ============================================================== */}
          <div className="space-y-3">
            {sampleResults.map((sec, secIdx) => (
              <div key={secIdx} className="space-y-1">
                {/* Department Header Banner */}
                {tableConfig.showDepartmentHeaders && (
                  <div className="bg-slate-200/90 text-slate-900 font-extrabold text-[10px] tracking-wider uppercase px-2 py-1 rounded-sm border-l-4 border-slate-700">
                    {sec.department}
                  </div>
                )}

                {/* Test Title & Specimen Subtitle */}
                <div className="flex justify-between items-baseline px-1 pt-0.5">
                  <h3 className="font-bold text-[11px] text-slate-900">{sec.testName}</h3>
                  <span className="text-[9px] text-slate-500 italic">
                    Specimen: {sec.specimen} | Method: {sec.method}
                  </span>
                </div>

                {/* Results Grid Header */}
                <div
                  className="grid text-[9px] font-bold text-slate-700 border-b border-t border-slate-400 py-1 bg-slate-50"
                  style={{
                    gridTemplateColumns: tableConfig.showMethodColumn
                      ? "1.8fr 0.8fr 0.3fr 0.9fr 1.4fr 1.2fr"
                      : "2.2fr 0.9fr 0.4fr 1.1fr 1.8fr"
                  }}
                >
                  <div>Investigation / Parameter</div>
                  <div>Result</div>
                  <div className="text-center">Flag</div>
                  <div>Unit</div>
                  <div>Biological Ref. Range</div>
                  {tableConfig.showMethodColumn && <div>Method</div>}
                </div>

                {/* Results Rows */}
                <div className="divide-y divide-slate-200 text-[9.5px]">
                  {sec.entries.map((row, rIdx) => {
                    const isAbnormal = Boolean(row.flag);
                    const shouldHighlight = isAbnormal && tableConfig.highlightAbnormal;
                    return (
                      <div
                        key={rIdx}
                        className={`grid py-1 items-center ${
                          shouldHighlight ? "bg-rose-50/50 font-semibold" : ""
                        }`}
                        style={{
                          gridTemplateColumns: tableConfig.showMethodColumn
                            ? "1.8fr 0.8fr 0.3fr 0.9fr 1.4fr 1.2fr"
                            : "2.2fr 0.9fr 0.4fr 1.1fr 1.8fr"
                        }}
                      >
                        <div className={shouldHighlight ? "text-rose-950 font-bold" : "text-slate-800"}>
                          {row.name}
                        </div>
                        <div className={shouldHighlight ? "text-rose-700 font-black" : "text-slate-900 font-medium"}>
                          {row.value}
                        </div>
                        <div className="text-center">
                          {row.flag && (
                            <span
                              className={`px-1 py-0.2 rounded text-[8px] font-black ${
                                shouldHighlight
                                  ? "bg-rose-600 text-white"
                                  : "bg-slate-200 text-slate-700"
                              }`}
                            >
                              {row.flag}
                            </span>
                          )}
                        </div>
                        <div className="text-slate-600 font-mono text-[9px]">{row.unit}</div>
                        <div className="text-slate-600 font-mono text-[9px]">{row.ref}</div>
                        {tableConfig.showMethodColumn && (
                          <div className="text-slate-500 text-[8.5px] italic">{row.method}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}

            {/* Clinical Comments / Diagnostic Causes interpretation section */}
            <div className="rounded bg-sky-50/60 border border-sky-200 p-2 text-[9px] space-y-0.5 mt-2">
              <p className="font-bold text-sky-950 flex items-center gap-1">
                <span>💬 Clinical Interpretation & Pathologist Comments:</span>
              </p>
              <p className="text-slate-700">
                • Elevated Fasting Blood Glucose (302 mg/dL) and Serum Potassium indicate severe hyperglycemia with moderate hyperkalemia. Immediate clinical evaluation & HbA1c correlation recommended.
              </p>
              <p className="text-slate-700">
                • Mild microcytic hypochromic picture observed (Low Hb & MCH). Suggest serum Ferritin and Iron studies.
              </p>
            </div>
          </div>

          {/* ============================================================== */}
          {/* FOOTER & MULTI-SIGNATORY SECTION                               */}
          {/* ============================================================== */}
          <div className="mt-6 pt-3 border-t border-slate-300">
            {/* End of Report Banner */}
            {isFieldEnabled(layout.footer.fields, "endOfReport") && (
              <div className="text-center text-[9px] text-slate-400 font-mono tracking-widest uppercase mb-4">
                ------------------ End of Diagnostic Report ------------------
              </div>
            )}

            {/* Verification QR + Multi Signatures */}
            <div className="flex justify-between items-end gap-4 pb-2">
              {/* QR Verification Block */}
              {isFieldEnabled(layout.footer.fields, "qrCode") && (
                <div className="flex items-center gap-2.5">
                  <div className="w-14 h-14 bg-white border border-slate-300 rounded p-1 flex items-center justify-center shadow-sm">
                    <QrCode className="w-12 h-12 text-slate-900" />
                  </div>
                  <div className="text-[8.5px] text-slate-600 space-y-0.5">
                    <p className="font-bold text-slate-800">Scan QR to verify authentic report</p>
                    <p className="text-slate-500">Tamper-evident 256-bit signature validation</p>
                    <p className="font-mono text-sky-700 font-medium">your-lab-domain/verify/SAMPLE-ORDER</p>
                  </div>
                </div>
              )}

              {/* Multi-Signatories Block */}
              <div className="grid grid-cols-3 gap-4 text-center text-[9px]">
                <div className="space-y-1">
                  <div className="h-6 flex items-end justify-center font-mono text-[9px] text-slate-400 italic">
                    [E-Signed]
                  </div>
                  <p className="font-bold text-slate-900 border-t border-slate-400 pt-0.5">Medical Lab Tech</p>
                  <p className="text-[8px] text-slate-500 font-medium">(DMLT, BMLT)</p>
                </div>

                <div className="space-y-1">
                  <div className="h-6 flex items-end justify-center font-mono text-[9px] text-slate-400 italic">
                    [Verified]
                  </div>
                  <p className="font-bold text-slate-900 border-t border-slate-400 pt-0.5">Dr. Payal Shah</p>
                  <p className="text-[8px] text-slate-500 font-medium">(MD, Pathologist)</p>
                </div>

                <div className="space-y-1">
                  <div className="h-6 flex items-end justify-center font-serif text-[11px] font-bold text-sky-900">
                    Dr. Vimal Shah
                  </div>
                  <p className="font-bold text-slate-900 border-t border-slate-400 pt-0.5">
                    {branding.medicalDirector || "Dr. Vimal Shah, MD"}
                  </p>
                  <p className="text-[8px] text-slate-500 font-medium">(Lead Pathologist · Reg #62915)</p>
                </div>
              </div>
            </div>

            {/* Bottom Helpline & Disclaimer Strip */}
            <div className="mt-3 pt-1.5 border-t border-slate-200 flex justify-between items-center text-[8.5px] text-slate-500 font-medium">
              <div>
                📞 Sample Collection & Helpline: <strong className="text-slate-700">{branding.phone || "0123456789"}</strong>
              </div>
              <div className="font-mono">Page 1 of 1</div>
            </div>
            {isFieldEnabled(layout.footer.fields, "disclaimer") && (
              <p className="text-[7.5px] text-slate-400 leading-tight mt-1 text-justify">
                {branding.reportDisclaimer ||
                  "This diagnostic report is computer-generated and electronically authenticated by licensed pathologists. Test results correlate with clinical history and findings."}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  </div>
);
};
