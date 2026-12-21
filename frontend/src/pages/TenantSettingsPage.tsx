import { FormEvent, useEffect, useState } from "react";
import { useTenant } from "../modules/tenant/tenant.context";
import { tenantConfigApi } from "../modules/tenant/tenantConfig.api";
import { ReportLayoutEditor } from "../modules/tenant/ReportLayoutEditor";
import { ReportLivePreview } from "../modules/tenant/ReportLivePreview";
import {
  defaultBranding,
  defaultFinance,
  defaultReportLayout,
  parseReportLayout,
  type ReportLayoutConfig,
  type TenantBranding
} from "../modules/tenant/tenant.types";
import { formatLabelKey } from "../utils/formatLabel";
import { Sliders, Save, Sparkles, Building2, CreditCard, Shield, CheckCircle } from "lucide-react";

export const TenantSettingsPage = (): JSX.Element => {
  const { tenantId, config, saas, branding, refreshConfig } = useTenant();
  const finance = config?.finance ?? defaultFinance();
  const brand = branding ?? defaultBranding();

  const [brandingName, setBrandingName] = useState(config?.brandingName ?? "");
  const [tagline, setTagline] = useState(brand.tagline ?? "Accurate | Caring | Instant");
  const [medicalDirector, setMedicalDirector] = useState(brand.medicalDirector ?? "Medical Director, Laboratory");
  const [labAddress, setLabAddress] = useState(brand.labHeaderAddress);
  const [nablRegNo, setNablRegNo] = useState(brand.nablRegNo);
  const [primaryColor, setPrimaryColor] = useState(brand.primaryColor);
  const [secondaryColor, setSecondaryColor] = useState(brand.secondaryColor);
  const [logoUrl, setLogoUrl] = useState(brand.logoUrl ?? "");
  const [secondaryLogoUrl, setSecondaryLogoUrl] = useState(brand.secondaryLogoUrl ?? "");
  const [phone, setPhone] = useState(brand.phone);
  const [email, setEmail] = useState(brand.email);
  const [website, setWebsite] = useState(brand.website);
  const [accreditationLine, setAccreditationLine] = useState(brand.accreditationLine);
  const [processedAtLabel, setProcessedAtLabel] = useState(brand.processedAtLabel);
  const [reportDisclaimer, setReportDisclaimer] = useState(brand.reportDisclaimer);
  const [reportLayout, setReportLayout] = useState<ReportLayoutConfig>(
    () => parseReportLayout(brand.reportLayout ?? defaultReportLayout())
  );
  const [reportTemplate, setReportTemplate] = useState<"STANDARD" | "DETAILED">(
    config?.reportTemplate ?? "STANDARD"
  );

  const [defaultGstPercent, setDefaultGstPercent] = useState(finance.defaultGstPercent);
  const [labGstin, setLabGstin] = useState(finance.labGstin);
  const [currencyCode, setCurrencyCode] = useState(finance.currencyCode);
  const [invoicePrefix, setInvoicePrefix] = useState(finance.invoicePrefix);
  const [placeOfSupply, setPlaceOfSupply] = useState(finance.placeOfSupply);

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!config) return;
    setBrandingName(config.brandingName ?? "");
    setReportTemplate(config.reportTemplate ?? "STANDARD");
    const b = { ...defaultBranding(), ...(config.branding ?? {}) };
    setTagline(b.tagline ?? "Accurate | Caring | Instant");
    setMedicalDirector(b.medicalDirector ?? "Medical Director, Laboratory");
    setLabAddress(b.labHeaderAddress);
    setNablRegNo(b.nablRegNo);
    setPrimaryColor(b.primaryColor);
    setSecondaryColor(b.secondaryColor);
    setLogoUrl(b.logoUrl ?? "");
    setSecondaryLogoUrl(b.secondaryLogoUrl ?? "");
    setPhone(b.phone ?? "");
    setEmail(b.email ?? "");
    setWebsite(b.website ?? "");
    setAccreditationLine(b.accreditationLine ?? "");
    setProcessedAtLabel(b.processedAtLabel ?? "");
    setReportDisclaimer(b.reportDisclaimer ?? defaultBranding().reportDisclaimer);
    setReportLayout(parseReportLayout(b.reportLayout ?? defaultReportLayout()));
    const f = config.finance ?? defaultFinance();
    setDefaultGstPercent(f.defaultGstPercent);
    setLabGstin(f.labGstin);
    setCurrencyCode(f.currencyCode);
    setInvoicePrefix(f.invoicePrefix);
    setPlaceOfSupply(f.placeOfSupply);
  }, [config]);

  const activeBrandingState: TenantBranding = {
    logoUrl: logoUrl.trim() || null,
    secondaryLogoUrl: secondaryLogoUrl.trim() || null,
    tagline: tagline.trim(),
    medicalDirector: medicalDirector.trim(),
    primaryColor,
    secondaryColor,
    labHeaderAddress: labAddress,
    nablRegNo,
    phone: phone.trim(),
    email: email.trim(),
    website: website.trim(),
    showNablBadge: reportLayout.header.fields.find((f) => f.id === "nablBadge")?.enabled ?? true,
    showNabhBadge: reportLayout.header.fields.find((f) => f.id === "nabhBadge")?.enabled ?? false,
    accreditationLine: accreditationLine.trim(),
    processedAtLabel: processedAtLabel.trim(),
    reportDisclaimer: reportDisclaimer.trim(),
    reportLayout
  };

  const onSave = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const trimmedName = brandingName.trim() || "Lab";
      await tenantConfigApi.update({
        name: trimmedName,
        brandingName: trimmedName,
        logoUrl: logoUrl.trim() || null,
        reportTemplate,
        branding: activeBrandingState,
        finance: {
          defaultGstPercent: Number(defaultGstPercent) || 0,
          labGstin: labGstin.trim(),
          currencyCode: currencyCode.trim().toUpperCase() || "INR",
          invoicePrefix: invoicePrefix.trim().toUpperCase() || "INV",
          placeOfSupply: placeOfSupply.trim()
        }
      });
      await refreshConfig();
      setMessage("Tenant configuration & pathology report layout saved successfully!");
    } catch {
      setError("Could not save configuration. You need Manager / Tenant Admin access.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="page-shell space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-700/60">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-slate-100 flex items-center gap-2.5">
            <Sliders className="w-6 h-6 text-sky-400" />
            Pathology Report Designer &amp; Tenant Engine
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Enterprise multi-tenant report designer with live interactive A4 canvas, custom badges, and dynamic letterhead presets.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={(e) => void onSave(e)}
            disabled={busy}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs shadow-lg shadow-sky-500/20 transition disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {busy ? "Saving Changes…" : "Save Configuration"}
          </button>
        </div>
      </div>

      {/* Status Messages */}
      {error && (
        <div className="p-3.5 rounded-xl border border-rose-500/40 bg-rose-950/30 text-rose-300 text-xs font-medium">
          {error}
        </div>
      )}
      {message && (
        <div className="p-3.5 rounded-xl border border-emerald-500/40 bg-emerald-950/30 text-emerald-300 text-xs font-medium flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-emerald-400" />
          {message}
        </div>
      )}

      {/* Main 2-Column Responsive Dashboard */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Configuration Controls (7 Cols on xl) */}
        <div className="xl:col-span-7 space-y-6">
          <form onSubmit={(e) => void onSave(e)} className="space-y-6">
            {/* Organization Identity Card */}
            <div className="p-5 rounded-2xl border border-slate-700/60 bg-slate-800/40 shadow-xl backdrop-blur-md space-y-4">
              <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-sky-400" /> Organization &amp; Hospital Identity
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">
                    Facility / Hospital Name *
                  </label>
                  <input
                    value={brandingName}
                    onChange={(e) => setBrandingName(e.target.value)}
                    required
                    placeholder="e.g. Apollo Pathology Labs / Drlogy Lab"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">
                    Lab Motto / Subtitle Tagline
                  </label>
                  <input
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                    placeholder="e.g. Accurate | Caring | Instant"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">
                    Primary Lab Logo URL
                  </label>
                  <input
                    value={logoUrl}
                    onChange={(e) => setLogoUrl(e.target.value)}
                    placeholder="https://… (PNG or JPG)"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">
                    Secondary Hospital / Partner Logo URL
                  </label>
                  <input
                    value={secondaryLogoUrl}
                    onChange={(e) => setSecondaryLogoUrl(e.target.value)}
                    placeholder="https://… (e.g. Corporate partner logo)"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">
                    Medical Director Designation
                  </label>
                  <input
                    value={medicalDirector}
                    onChange={(e) => setMedicalDirector(e.target.value)}
                    placeholder="MEDICAL DIRECTOR, LABORATORY"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">
                    NABL Registration Number
                  </label>
                  <input
                    value={nablRegNo}
                    onChange={(e) => setNablRegNo(e.target.value)}
                    placeholder="e.g. MC-2849"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-slate-300 block mb-1">
                    Physical Facility Address
                  </label>
                  <input
                    value={labAddress}
                    onChange={(e) => setLabAddress(e.target.value)}
                    placeholder="100 Main Street, Suite 400, Mumbai / New York"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">Phone / Helpline</label>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91-0123456789"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">Official Reporting Email</label>
                  <input
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="reports@lab.com"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">Web Portal URL</label>
                  <input
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="www.diaglab.cloud"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">Lab Code / Processed At</label>
                  <input
                    value={processedAtLabel}
                    onChange={(e) => setProcessedAtLabel(e.target.value)}
                    placeholder="LC-9901 (Main Central Processing Hub)"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>

                {/* Primary & Secondary Color Pickers */}
                <div className="flex items-center gap-4">
                  <div>
                    <label className="text-xs font-medium text-slate-300 block mb-1">Primary Color</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={primaryColor}
                        onChange={(e) => setPrimaryColor(e.target.value)}
                        className="w-8 h-8 rounded border border-slate-600 bg-transparent cursor-pointer"
                      />
                      <span className="font-mono text-xs text-slate-300 uppercase">{primaryColor}</span>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-300 block mb-1">Secondary Color</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={secondaryColor}
                        onChange={(e) => setSecondaryColor(e.target.value)}
                        className="w-8 h-8 rounded border border-slate-600 bg-transparent cursor-pointer"
                      />
                      <span className="font-mono text-xs text-slate-300 uppercase">{secondaryColor}</span>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">PDF Engine Mode</label>
                  <select
                    value={reportTemplate}
                    onChange={(e) => setReportTemplate(e.target.value as "STANDARD" | "DETAILED")}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-200"
                  >
                    <option value="STANDARD">Standard (Core Clinical Results)</option>
                    <option value="DETAILED">Detailed (Notes, Signatures &amp; Comments)</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-slate-300 block mb-1">Accreditation Line</label>
                  <input
                    value={accreditationLine}
                    onChange={(e) => setAccreditationLine(e.target.value)}
                    placeholder="ISO 15189:2022 Certified &amp; NABL Accredited"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-slate-300 block mb-1">Report Legal Disclaimer</label>
                  <textarea
                    value={reportDisclaimer}
                    onChange={(e) => setReportDisclaimer(e.target.value)}
                    rows={2}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
              </div>
            </div>

            {/* Pathology Report Layout Designer */}
            <div className="p-5 rounded-2xl border border-slate-700/60 bg-slate-800/40 shadow-xl backdrop-blur-md">
              <h2 className="text-sm font-bold text-slate-200 mb-4 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-sky-400" /> Interactive Report Designer
              </h2>
              <ReportLayoutEditor value={reportLayout} onChange={setReportLayout} />
            </div>

            {/* Finance & GST Defaults Card */}
            <div className="p-5 rounded-2xl border border-slate-700/60 bg-slate-800/40 shadow-xl backdrop-blur-md space-y-4">
              <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-sky-400" /> ERP Finance &amp; Tax Defaults
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">Default GST %</label>
                  <input
                    type="number"
                    min={0}
                    max={40}
                    step={0.01}
                    value={defaultGstPercent}
                    onChange={(e) => setDefaultGstPercent(Number(e.target.value))}
                    required
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">Lab GSTIN</label>
                  <input
                    value={labGstin}
                    onChange={(e) => setLabGstin(e.target.value)}
                    placeholder="27AABCT1332L000"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">Currency Code</label>
                  <input
                    value={currencyCode}
                    onChange={(e) => setCurrencyCode(e.target.value)}
                    maxLength={3}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 font-mono uppercase"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">Invoice Prefix</label>
                  <input
                    value={invoicePrefix}
                    onChange={(e) => setInvoicePrefix(e.target.value)}
                    maxLength={16}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 font-mono uppercase"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-slate-300 block mb-1">Place of Supply (State / UT)</label>
                  <input
                    value={placeOfSupply}
                    onChange={(e) => setPlaceOfSupply(e.target.value)}
                    placeholder="e.g. Maharashtra (27)"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={busy}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs shadow-lg shadow-sky-500/20 transition disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {busy ? "Saving Configuration…" : "Save All Changes"}
              </button>
            </div>
          </form>

          {/* SaaS Plan Info */}
          {saas && (
            <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/40 text-xs flex items-center justify-between">
              <div className="flex items-center gap-2 text-slate-400">
                <Shield className="w-4 h-4 text-emerald-400" />
                <span>Tenant ID: <code className="text-slate-300">{tenantId}</code></span>
              </div>
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-400 font-bold font-mono">
                  {saas.plan}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 font-bold font-mono">
                  {saas.subscriptionStatus}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Sticky Real-Time Live Preview Canvas (5 Cols on xl) */}
        <div className="xl:col-span-5 xl:sticky xl:top-4 xl:h-[calc(100vh-2.5rem)] flex flex-col space-y-3">
          <ReportLivePreview
            branding={activeBrandingState}
            labName={brandingName.trim() || "DiagLab Diagnostics"}
            layout={reportLayout}
          />
        </div>
      </div>
    </section>
  );
};
