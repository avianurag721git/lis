import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import { useTenant } from "../modules/tenant/tenant.context";
import { tenantConfigApi } from "../modules/tenant/tenantConfig.api";
import { Link, useNavigate } from "react-router-dom";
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
import { Sliders, Save, Sparkles, Building2, CreditCard, Shield, CheckCircle, Upload, X, Loader2 } from "lucide-react";

type LogoUploadFieldProps = {
  id: string;
  label: string;
  alt: string;
  value: string;
  onChange: (url: string) => void;
};

const LogoUploadField = ({ id, label, alt, value, onChange }: LogoUploadFieldProps): JSX.Element => {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setUploadError("Logo image must be 2 MB or smaller.");
      return;
    }
    setUploadError("");
    setUploading(true);
    void tenantConfigApi
      .uploadLogo(file)
      .then(({ url }) => onChange(url))
      .catch((err: unknown) => {
        const msg =
          (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          "Logo upload failed. Try a smaller PNG or JPG.";
        setUploadError(msg);
      })
      .finally(() => setUploading(false));
  };

  return (
    <div>
      <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor={id}>
        {label}
      </label>
      <div className="flex items-center gap-2">
        <label
          htmlFor={id}
          className="flex-1 flex items-center justify-center gap-2 bg-slate-900 border border-dashed border-slate-600 hover:border-sky-500 rounded-lg px-3 py-1.5 text-xs text-slate-200 cursor-pointer transition"
        >
          {uploading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
              <span>Uploading to cloud storage…</span>
            </>
          ) : (
            <>
              <Upload className="w-3.5 h-3.5 text-sky-400" />
              <span>{value ? "Replace logo image" : "Choose logo image"}</span>
            </>
          )}
          <input
            id={id}
            type="file"
            accept="image/png,image/jpeg,image/jpg,image/webp"
            className="sr-only"
            disabled={uploading}
            onChange={handleFileChange}
          />
        </label>
        {value ? (
          <div className="flex items-center gap-1.5 shrink-0">
            <img
              src={value}
              alt={alt}
              className="h-8 w-8 rounded border border-slate-700 bg-white object-contain p-0.5"
            />
            <button
              type="button"
              onClick={() => onChange("")}
              className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
              title="Remove logo"
              aria-label={`Remove ${alt.toLowerCase()}`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : null}
      </div>
      {uploadError ? (
        <p className="text-[11px] text-rose-400 mt-1">{uploadError}</p>
      ) : value ? (
        <p className="text-[10px] text-slate-400 mt-1 truncate font-mono" title={value}>
          {value.startsWith("data:") ? "Uploaded (inline image)" : value}
        </p>
      ) : null}
    </div>
  );
};

export const TenantSettingsPage = (): JSX.Element => {
  const navigate = useNavigate();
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

  // The form must only ever save values loaded from the server; saving defaults would wipe stored settings.
  const configLoaded = Boolean(config);

  const onSave = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!configLoaded) return;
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
      if (window.history.length > 1) {
        navigate(-1);
      } else {
        navigate("/");
      }
    } catch (err) {
      const apiMessage = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(apiMessage ?? "Could not save configuration. You need Manager / Tenant Admin access.");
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
            disabled={busy || !configLoaded}
            title={configLoaded ? undefined : "Loading saved settings…"}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs shadow-lg shadow-sky-500/20 transition disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {busy ? "Saving Changes…" : "Save Configuration"}
          </button>
        </div>
      </div>

      {/* Status Messages */}
      {!configLoaded && (
        <div className="p-3.5 rounded-xl border border-slate-600 bg-slate-900/40 text-slate-300 text-xs" role="status">
          Loading your saved settings… Saving is enabled once they have loaded.
        </div>
      )}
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
                  <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor="tenant-setting-1">
                    Facility / Hospital Name *
                  </label>
                  <input id="tenant-setting-1"
                    value={brandingName}
                    onChange={(e) => setBrandingName(e.target.value)}
                    required
                    placeholder="Your laboratory's registered name"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor="tenant-setting-2">
                    Lab Motto / Subtitle Tagline
                  </label>
                  <input id="tenant-setting-2"
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                    placeholder="e.g. Accurate | Caring | Instant"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <LogoUploadField
                  id="tenant-setting-3"
                  label="Primary Lab Logo (PNG / JPG / WebP)"
                  alt="Primary lab logo preview"
                  value={logoUrl}
                  onChange={setLogoUrl}
                />

                <LogoUploadField
                  id="tenant-setting-4"
                  label="Secondary Hospital / Partner Logo (PNG / JPG / WebP)"
                  alt="Secondary partner logo preview"
                  value={secondaryLogoUrl}
                  onChange={setSecondaryLogoUrl}
                />

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor="tenant-setting-5">
                    Medical Director Designation
                  </label>
                  <input id="tenant-setting-5"
                    value={medicalDirector}
                    onChange={(e) => setMedicalDirector(e.target.value)}
                    placeholder="MEDICAL DIRECTOR, LABORATORY"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor="tenant-setting-6">
                    NABL Registration Number
                  </label>
                  <input id="tenant-setting-6"
                    value={nablRegNo}
                    onChange={(e) => setNablRegNo(e.target.value)}
                    placeholder="Leave blank unless NABL accredited"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Reports show the NABL mark only when this is filled in.
                  </p>
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor="tenant-setting-7">
                    Physical Facility Address *
                  </label>
                  <input id="tenant-setting-7"
                    value={labAddress}
                    onChange={(e) => setLabAddress(e.target.value)}
                    placeholder="100 Main Street, Suite 400, Mumbai / New York"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Shown on reports and required for the Primary location setup step (along with Place of Supply below).
                  </p>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor="tenant-setting-8">Phone / Helpline</label>
                  <input id="tenant-setting-8"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91-0123456789"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor="tenant-setting-9">Official Reporting Email</label>
                  <input id="tenant-setting-9"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="reports@lab.com"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor="tenant-setting-10">Web Portal URL</label>
                  <input id="tenant-setting-10"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="www.yourlab.example"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor="tenant-setting-11">Lab Code / Processed At</label>
                  <input id="tenant-setting-11"
                    value={processedAtLabel}
                    onChange={(e) => setProcessedAtLabel(e.target.value)}
                    placeholder="e.g. lab code or processing site name"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>

                {/* Primary & Secondary Color Pickers */}
                <div className="flex items-center gap-4">
                  <div>
                    <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor="tenant-setting-12">Primary Color</label>
                    <div className="flex items-center gap-2">
                      <input id="tenant-setting-12"
                        type="color"
                        value={primaryColor}
                        onChange={(e) => setPrimaryColor(e.target.value)}
                        className="w-8 h-8 rounded border border-slate-600 bg-transparent cursor-pointer"
                      />
                      <span className="font-mono text-xs text-slate-300 uppercase">{primaryColor}</span>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor="tenant-setting-13">Secondary Color</label>
                    <div className="flex items-center gap-2">
                      <input id="tenant-setting-13"
                        type="color"
                        value={secondaryColor}
                        onChange={(e) => setSecondaryColor(e.target.value)}
                        className="w-8 h-8 rounded border border-slate-600 bg-transparent cursor-pointer"
                      />
                      <span className="font-mono text-xs text-slate-300 uppercase">{secondaryColor}</span>
                    </div>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor="tenant-setting-15">Accreditation Line</label>
                  <input id="tenant-setting-15"
                    value={accreditationLine}
                    onChange={(e) => setAccreditationLine(e.target.value)}
                    placeholder="Only state accreditations your lab currently holds"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor="tenant-setting-16">Report Legal Disclaimer</label>
                  <textarea id="tenant-setting-16"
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
              <h2 className="text-sm font-bold text-slate-200 mb-2 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-sky-400" /> Report layout
              </h2>
              <p className="text-xs text-slate-300">
                Report layout and style are managed as versioned{" "}
                <Link to="/settings/report-templates" className="text-sky-300 underline">
                  report templates
                </Link>
                . The branding above (logo, colours, contact details, disclaimer) applies to every template. Until a template
                is activated, reports keep using the layout shown in the preview.
              </p>
            </div>

            {/* Finance & GST Defaults Card */}
            <div className="p-5 rounded-2xl border border-slate-700/60 bg-slate-800/40 shadow-xl backdrop-blur-md space-y-4">
              <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-sky-400" /> ERP Finance &amp; Tax Defaults
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor="tenant-setting-17">Default GST %</label>
                  <input id="tenant-setting-17"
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
                  <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor="tenant-setting-18">Lab GSTIN</label>
                  <input id="tenant-setting-18"
                    value={labGstin}
                    onChange={(e) => setLabGstin(e.target.value)}
                    placeholder="15-character GSTIN (leave blank if not registered)"
                    maxLength={15}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor="tenant-setting-19">Currency Code</label>
                  <input id="tenant-setting-19"
                    value={currencyCode}
                    onChange={(e) => setCurrencyCode(e.target.value)}
                    maxLength={3}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 font-mono uppercase"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor="tenant-setting-20">Invoice Prefix</label>
                  <input id="tenant-setting-20"
                    value={invoicePrefix}
                    onChange={(e) => setInvoicePrefix(e.target.value)}
                    maxLength={16}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 font-mono uppercase"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor="tenant-setting-21">Place of Supply (State / UT) *</label>
                  <input id="tenant-setting-21"
                    value={placeOfSupply}
                    onChange={(e) => setPlaceOfSupply(e.target.value)}
                    placeholder="e.g. Maharashtra (27)"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Required for tax invoices and the Primary location setup step (along with Physical Facility Address above).
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={busy || !configLoaded}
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
            labName={brandingName.trim() || "Your laboratory"}
            layout={reportLayout}
          />
        </div>
      </div>
    </section>
  );
};
