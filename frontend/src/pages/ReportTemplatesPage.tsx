import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Copy, FileText, History, Plus, Power, Star, X } from "lucide-react";
import {
  reportTemplatesApi,
  ReportMode,
  ReportTemplateDetail,
  ReportTemplateSummary,
  TemplateStatus
} from "../features/report-templates/reportTemplates.service";
import { ReportLayoutEditor } from "../modules/tenant/ReportLayoutEditor";
import { ReportLivePreview } from "../modules/tenant/ReportLivePreview";
import { useTenant } from "../modules/tenant/tenant.context";
import { formatDateTime } from "../utils/dateFormat";
import { defaultBranding, type ReportLayoutConfig } from "../modules/tenant/tenant.types";
import { catalogApi } from "../modules/catalog/catalog.service";
import { ONBOARDING_QUERY_KEY } from "../modules/tenant/onboarding.service";
import { apiErrorMessage } from "../features/b2b/walletTopup";

const LIST_KEY = ["report-templates"] as const;

const inputCls =
  "w-full rounded-lg border border-border bg-canvas-subtle/60 px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/35";

const STATUS_LABEL: Record<TemplateStatus, string> = {
  DRAFT: "Draft",
  ACTIVE: "Active",
  INACTIVE: "Inactive",
  ARCHIVED: "Archived"
};

const STATUS_CLS: Record<TemplateStatus, string> = {
  DRAFT: "bg-amber-100 text-amber-800",
  ACTIVE: "bg-emerald-100 text-emerald-800",
  INACTIVE: "bg-slate-200 text-slate-700",
  ARCHIVED: "bg-slate-100 text-slate-500"
};

const MODE_LABEL: Record<ReportMode, string> = {
  STANDARD: "Standard — results, ranges and flags",
  DETAILED: "Detailed — adds clinical impression and interpretive notes"
};

type Draft = { layout: ReportLayoutConfig; reportMode: ReportMode; changeNote: string };
type Notice = { kind: "ok" | "error"; text: string };

export const ReportTemplatesPage = (): JSX.Element => {
  const qc = useQueryClient();
  const { config, branding } = useTenant();
  const brand = { ...defaultBranding(), ...(branding ?? {}) };
  const labName = config?.brandingName?.trim() || "Your laboratory";

  const [showArchived, setShowArchived] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [createForm, setCreateForm] = useState<{ name: string; startFrom: "BLANK" | "LAB_LAYOUT"; reportMode: ReportMode }>({
    name: "",
    startFrom: "LAB_LAYOUT",
    reportMode: "STANDARD"
  });
  const [createError, setCreateError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [details, setDetails] = useState<{ name: string; description: string; departmentIds: string[] } | null>(null);
  const [viewingVersion, setViewingVersion] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; body: string; action: () => void } | null>(null);
  const [duplicateName, setDuplicateName] = useState<string | null>(null);

  const { data: templates = [], isLoading, isError, error } = useQuery({
    queryKey: [...LIST_KEY, showArchived],
    queryFn: () => reportTemplatesApi.list(showArchived)
  });

  const { data: departments = [] } = useQuery({
    queryKey: ["catalog-departments"],
    queryFn: () => catalogApi.listDepartments()
  });

  const { data: selected } = useQuery({
    queryKey: [...LIST_KEY, "detail", selectedId],
    queryFn: () => reportTemplatesApi.get(selectedId!),
    enabled: Boolean(selectedId)
  });

  const { data: versionView } = useQuery({
    queryKey: [...LIST_KEY, "version", selectedId, viewingVersion],
    queryFn: () => reportTemplatesApi.version(selectedId!, viewingVersion!),
    enabled: Boolean(selectedId && viewingVersion)
  });

  useEffect(() => {
    if (!selected) return;
    setDraft({ layout: selected.layout, reportMode: selected.reportMode, changeNote: "" });
    setDetails({ name: selected.name, description: selected.description, departmentIds: selected.departmentIds });
    setViewingVersion(null);
  }, [selected?.id, selected?.currentVersion]);

  const dirty = useMemo(
    () =>
      Boolean(
        selected &&
          draft &&
          (draft.reportMode !== selected.reportMode || JSON.stringify(draft.layout) !== JSON.stringify(selected.layout))
      ),
    [selected, draft]
  );

  const detailsDirty = Boolean(
    selected &&
      details &&
      (details.name.trim() !== selected.name ||
        details.description.trim() !== selected.description ||
        [...details.departmentIds].sort().join() !== [...selected.departmentIds].sort().join())
  );

  const refresh = async (t?: ReportTemplateDetail): Promise<void> => {
    if (t) qc.setQueryData([...LIST_KEY, "detail", t.id], t);
    await qc.invalidateQueries({ queryKey: LIST_KEY });
    await qc.invalidateQueries({ queryKey: ONBOARDING_QUERY_KEY });
  };

  const fail = (fallback: string) => (e: unknown) => setNotice({ kind: "error", text: apiErrorMessage(e, fallback) });

  const create = useMutation({
    mutationFn: () =>
      reportTemplatesApi.create({
        name: createForm.name.trim(),
        startFrom: createForm.startFrom,
        ...(createForm.startFrom === "BLANK" ? { reportMode: createForm.reportMode } : {})
      }),
    onSuccess: async (t) => {
      setCreateForm({ ...createForm, name: "" });
      setCreateError("");
      setSelectedId(t.id);
      setNotice({ kind: "ok", text: `“${t.name}” created as a draft. Adjust the layout, then activate it.` });
      await refresh(t);
    },
    onError: (e) => setCreateError(apiErrorMessage(e, "Could not create the template."))
  });

  const publish = useMutation({
    mutationFn: () =>
      reportTemplatesApi.publish(selected!.id, {
        layout: draft!.layout,
        reportMode: draft!.reportMode,
        changeNote: draft!.changeNote.trim(),
        expectedVersion: selected!.currentVersion
      }),
    onSuccess: async (t) => {
      setNotice({
        kind: "ok",
        text: `Saved as version ${t.currentVersion}. New reports use it${t.status === "ACTIVE" ? "" : " once the template is active"}; reports already issued keep their original version.`
      });
      await refresh(t);
    },
    onError: fail("Could not save the new version.")
  });

  const saveDetails = useMutation({
    mutationFn: () =>
      reportTemplatesApi.update(selected!.id, {
        name: details!.name.trim(),
        description: details!.description.trim(),
        departmentIds: details!.departmentIds
      }),
    onSuccess: async (t) => {
      setNotice({ kind: "ok", text: "Template details saved." });
      await refresh(t);
    },
    onError: fail("Could not save details.")
  });

  const setStatus = useMutation({
    mutationFn: (status: "ACTIVE" | "INACTIVE" | "ARCHIVED") => reportTemplatesApi.setStatus(selected!.id, status),
    onSuccess: async (t) => {
      setNotice({ kind: "ok", text: `“${t.name}” is now ${STATUS_LABEL[t.status].toLowerCase()}.` });
      await refresh(t);
    },
    onError: fail("Could not change the status.")
  });

  const makeDefault = useMutation({
    mutationFn: () => reportTemplatesApi.setDefault(selected!.id),
    onSuccess: async (t) => {
      setNotice({ kind: "ok", text: `“${t.name}” is now the default report template.` });
      await refresh(t);
    },
    onError: fail("Could not make this the default.")
  });

  const duplicate = useMutation({
    mutationFn: (name: string) => reportTemplatesApi.duplicate(selected!.id, name),
    onSuccess: async (t) => {
      setDuplicateName(null);
      setSelectedId(t.id);
      setNotice({ kind: "ok", text: `Copied to “${t.name}” (draft).` });
      await refresh(t);
    },
    onError: fail("Could not duplicate the template.")
  });

  const selectTemplate = (t: ReportTemplateSummary): void => {
    if (t.id === selectedId) return;
    const go = (): void => {
      setSelectedId(t.id);
      setNotice(null);
    };
    if (dirty || detailsDirty) {
      setConfirm({ title: "Discard unsaved changes?", body: "Your layout or detail edits have not been saved.", action: go });
    } else {
      go();
    }
  };

  const onCreate = (e: FormEvent): void => {
    e.preventDefault();
    if (createForm.name.trim().length < 2) {
      setCreateError("Give the template a name (at least 2 characters).");
      return;
    }
    create.mutate();
  };

  const archived = selected?.status === "ARCHIVED";
  const previewLayout = viewingVersion && versionView ? versionView.layout : draft?.layout;
  const busy = publish.isPending || setStatus.isPending || makeDefault.isPending || saveDetails.isPending;

  return (
    <section className="page-shell space-y-6">
      <div className="page-head">
        <h1 className="page-title flex items-center gap-2.5">
          <FileText className="h-6 w-6 text-primary" aria-hidden />
          Report templates
        </h1>
        <p className="page-subtitle mt-1 max-w-3xl">
          Templates control how patient reports look: header, patient details, results table and footer. Every save
          creates a new version; reports already issued keep the version they were printed with. The signature on a
          report always belongs to the pathologist who approved the results. Logo, colours and contact details come
          from <Link to="/settings/tenant" className="text-primary underline">lab settings</Link>.
        </p>
      </div>

      {notice && (
        <div
          role={notice.kind === "error" ? "alert" : "status"}
          className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
            notice.kind === "error"
              ? "border-medical-rose/30 bg-medical-rose/10 text-medical-rose"
              : "border-medical-emerald/30 bg-medical-emerald/10 text-medical-emerald"
          }`}
          data-testid="template-notice"
        >
          <span className="flex-1">{notice.text}</span>
          <button type="button" aria-label="Dismiss message" onClick={() => setNotice(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="space-y-4">
          <form onSubmit={onCreate} className="rounded-xl border border-border bg-card p-4 shadow-sm space-y-3" aria-labelledby="new-template-title">
            <h2 id="new-template-title" className="text-sm font-semibold flex items-center gap-2">
              <Plus className="h-4 w-4 text-primary" aria-hidden /> New template
            </h2>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Name</span>
              <input
                className={inputCls}
                value={createForm.name}
                maxLength={80}
                onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                placeholder="e.g. Standard lab report"
                data-testid="template-new-name"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Start from</span>
              <select
                className={inputCls}
                value={createForm.startFrom}
                onChange={(e) => setCreateForm({ ...createForm, startFrom: e.target.value as "BLANK" | "LAB_LAYOUT" })}
                data-testid="template-new-start"
              >
                <option value="LAB_LAYOUT">My lab's current report layout</option>
                <option value="BLANK">Default layout</option>
              </select>
            </label>
            {createForm.startFrom === "BLANK" ? (
              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Report style</span>
                <select
                  className={inputCls}
                  value={createForm.reportMode}
                  onChange={(e) => setCreateForm({ ...createForm, reportMode: e.target.value as ReportMode })}
                >
                  <option value="STANDARD">{MODE_LABEL.STANDARD}</option>
                  <option value="DETAILED">{MODE_LABEL.DETAILED}</option>
                </select>
              </label>
            ) : null}
            {createError ? (
              <p className="text-xs text-medical-rose" role="alert">
                {createError}
              </p>
            ) : null}
            <button type="submit" className="btn btn-primary w-full" disabled={create.isPending} data-testid="template-create">
              {create.isPending ? "Creating…" : "Create draft"}
            </button>
          </form>

          <div className="rounded-xl border border-border bg-card p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Templates</h2>
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
                Show archived
              </label>
            </div>
            {isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
            {isError ? (
              <p className="text-sm text-medical-rose" role="alert">
                {apiErrorMessage(error, "Could not load templates.")}
              </p>
            ) : null}
            {!isLoading && templates.length === 0 ? (
              <p className="text-sm text-muted-foreground" data-testid="template-empty">
                No templates yet. Until you activate one, reports use your lab's current layout from lab settings.
              </p>
            ) : null}
            <ul className="space-y-2" data-testid="template-list">
              {templates.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => selectTemplate(t)}
                    aria-current={t.id === selectedId ? "true" : undefined}
                    className={`w-full rounded-lg border px-3 py-2 text-left text-sm transition ${
                      t.id === selectedId ? "border-primary bg-primary/5" : "border-border hover:bg-canvas-subtle"
                    }`}
                    data-testid={`template-item-${t.name}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium truncate">{t.name}</span>
                      {t.isDefault ? <Star className="h-4 w-4 shrink-0 fill-amber-400 text-amber-500" aria-label="Default template" /> : null}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <span className={`rounded px-1.5 py-0.5 font-medium ${STATUS_CLS[t.status]}`}>{STATUS_LABEL[t.status]}</span>
                      <span>v{t.currentVersion}</span>
                      <span>· {t.reportMode === "DETAILED" ? "Detailed" : "Standard"}</span>
                      {t.departmentIds.length > 0 ? <span>· {t.departmentIds.length} dept.</span> : null}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </aside>

        {!selected || !draft || !details ? (
          <div className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
            Select a template to edit it, or create a new one.
          </div>
        ) : (
          <div className="min-w-0 space-y-4" data-testid="template-editor">
            <div className="rounded-xl border border-border bg-card p-4 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold flex items-center gap-2">
                  {selected.name}
                  <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${STATUS_CLS[selected.status]}`} data-testid="template-status">
                    {STATUS_LABEL[selected.status]}
                  </span>
                  {selected.isDefault ? (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800" data-testid="template-default-badge">
                      Default
                    </span>
                  ) : null}
                </h2>
                <div className="flex flex-wrap gap-2">
                  {selected.status === "DRAFT" || selected.status === "INACTIVE" ? (
                    <button type="button" className="btn btn-primary btn-sm" disabled={busy || dirty} onClick={() => setStatus.mutate("ACTIVE")} data-testid="template-activate" title={dirty ? "Save or discard layout changes first" : undefined}>
                      <Power className="h-3.5 w-3.5" aria-hidden /> Activate
                    </button>
                  ) : null}
                  {selected.status === "ACTIVE" && !selected.isDefault ? (
                    <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => makeDefault.mutate()} data-testid="template-make-default">
                      <Star className="h-3.5 w-3.5" aria-hidden /> Make default
                    </button>
                  ) : null}
                  {selected.status === "ACTIVE" && !selected.isDefault ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy}
                      onClick={() =>
                        setConfirm({
                          title: `Deactivate “${selected.name}”?`,
                          body: "New reports will stop using it. Reports already issued are not affected.",
                          action: () => setStatus.mutate("INACTIVE")
                        })
                      }
                      data-testid="template-deactivate"
                    >
                      Deactivate
                    </button>
                  ) : null}
                  {!archived ? (
                    <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setDuplicateName(`${selected.name} (copy)`)} data-testid="template-duplicate">
                      <Copy className="h-3.5 w-3.5" aria-hidden /> Duplicate
                    </button>
                  ) : null}
                  {!archived && !selected.isDefault ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy}
                      onClick={() =>
                        setConfirm({
                          title: `Archive “${selected.name}”?`,
                          body: "Archived templates cannot be edited or activated again. Its version history and the reports issued with it are kept.",
                          action: () => setStatus.mutate("ARCHIVED")
                        })
                      }
                      data-testid="template-archive"
                    >
                      <Archive className="h-3.5 w-3.5" aria-hidden /> Archive
                    </button>
                  ) : null}
                </div>
              </div>
              {selected.isDefault ? (
                <p className="text-xs text-muted-foreground">
                  The default template is used for every report that no department-specific template covers. To deactivate or
                  archive it, make another template the default first.
                </p>
              ) : null}
              <p className="text-xs text-muted-foreground" data-testid="template-issued-count">
                {selected.issuedReportCount === 0
                  ? "No reports have been issued with this template yet."
                  : `${selected.issuedReportCount} report version(s) issued with this template. They keep the layout they were issued with.`}
              </p>

              <fieldset disabled={archived} className="grid gap-3 md:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">Name</span>
                  <input className={inputCls} value={details.name} maxLength={80} onChange={(e) => setDetails({ ...details, name: e.target.value })} data-testid="template-name" />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">Description (optional)</span>
                  <input className={inputCls} value={details.description} maxLength={300} onChange={(e) => setDetails({ ...details, description: e.target.value })} />
                </label>
                <div className="md:col-span-2 space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    Use for departments (optional). Leave all unticked to use this template only as the default.
                  </span>
                  <div className="flex flex-wrap gap-3" data-testid="template-departments">
                    {departments.map((d) => (
                      <label key={d.id} className="flex items-center gap-1.5 text-sm">
                        <input
                          type="checkbox"
                          checked={details.departmentIds.includes(d.id)}
                          onChange={(e) =>
                            setDetails({
                              ...details,
                              departmentIds: e.target.checked
                                ? [...details.departmentIds, d.id]
                                : details.departmentIds.filter((x) => x !== d.id)
                            })
                          }
                        />
                        {d.name}
                      </label>
                    ))}
                    {departments.length === 0 ? <span className="text-xs text-muted-foreground">No departments yet.</span> : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    A department template is used when every test on the report belongs to its ticked departments.
                  </p>
                </div>
                <div className="md:col-span-2">
                  <button type="button" className="btn btn-secondary btn-sm" disabled={!detailsDirty || saveDetails.isPending || details.name.trim().length < 2} onClick={() => saveDetails.mutate()} data-testid="template-save-details">
                    {saveDetails.isPending ? "Saving…" : "Save details"}
                  </button>
                </div>
              </fieldset>
            </div>

            <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_minmax(360px,0.9fr)]">
              <div className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-sm space-y-3">
                <h3 className="text-sm font-semibold">Layout — editing version {selected.currentVersion + 1}</h3>
                <fieldset disabled={archived} className="min-w-0 space-y-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">Report style</span>
                    <select className={inputCls} value={draft.reportMode} onChange={(e) => setDraft({ ...draft, reportMode: e.target.value as ReportMode })} data-testid="template-mode">
                      <option value="STANDARD">{MODE_LABEL.STANDARD}</option>
                      <option value="DETAILED">{MODE_LABEL.DETAILED}</option>
                    </select>
                  </label>
                  <ReportLayoutEditor value={draft.layout} onChange={(layout) => setDraft({ ...draft, layout })} />
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">What changed? (kept in the version history)</span>
                    <input
                      className={inputCls}
                      value={draft.changeNote}
                      maxLength={300}
                      onChange={(e) => setDraft({ ...draft, changeNote: e.target.value })}
                      placeholder="e.g. Hide method column"
                      data-testid="template-change-note"
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={!dirty || draft.changeNote.trim().length < 3 || publish.isPending}
                      onClick={() => publish.mutate()}
                      data-testid="template-publish"
                    >
                      {publish.isPending ? "Saving…" : `Save as version ${selected.currentVersion + 1}`}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={!dirty}
                      onClick={() => setDraft({ layout: selected.layout, reportMode: selected.reportMode, changeNote: "" })}
                    >
                      Discard changes
                    </button>
                  </div>
                  {dirty && draft.changeNote.trim().length < 3 ? (
                    <p className="text-xs text-muted-foreground">Describe the change to save a new version.</p>
                  ) : null}
                </fieldset>
              </div>

              <div className="space-y-3">
                {viewingVersion ? (
                  <div className="flex items-center justify-between rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <span>Previewing version {viewingVersion} (read-only)</span>
                    <span className="flex gap-2">
                      {versionView && !archived ? (
                        <button
                          type="button"
                          className="underline"
                          onClick={() => {
                            setDraft({ layout: versionView.layout, reportMode: versionView.reportMode, changeNote: `Restore version ${viewingVersion}` });
                            setViewingVersion(null);
                          }}
                        >
                          Load into editor
                        </button>
                      ) : null}
                      <button type="button" className="underline" onClick={() => setViewingVersion(null)}>
                        Back to editor
                      </button>
                    </span>
                  </div>
                ) : null}
                {previewLayout ? <ReportLivePreview branding={brand} labName={labName} layout={previewLayout} /> : null}

                <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
                  <h3 className="text-sm font-semibold flex items-center gap-2 mb-2">
                    <History className="h-4 w-4 text-primary" aria-hidden /> Version history
                  </h3>
                  <ol className="space-y-1.5 text-sm" data-testid="template-versions">
                    {selected.versions.map((v) => (
                      <li key={v.id} className="flex items-start justify-between gap-2">
                        <span>
                          <strong>v{v.version}</strong>
                          {v.version === selected.currentVersion ? " (current)" : ""} — {v.changeNote || "—"}
                          <span className="block text-xs text-muted-foreground">
                            {formatDateTime(v.createdAt)}
                            {v.createdByName ? ` · ${v.createdByName}` : ""} · {v.reportMode === "DETAILED" ? "Detailed" : "Standard"}
                          </span>
                        </span>
                        {v.version !== selected.currentVersion ? (
                          <button type="button" className="text-xs text-primary underline shrink-0" onClick={() => setViewingVersion(v.version)}>
                            Preview
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {duplicateName !== null ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="dup-title">
          <form
            className="w-full max-w-md rounded-xl bg-card p-5 shadow-xl space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (duplicateName.trim().length >= 2) duplicate.mutate(duplicateName.trim());
            }}
          >
            <h2 id="dup-title" className="text-base font-semibold">
              Duplicate template
            </h2>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Name for the copy</span>
              <input className={inputCls} value={duplicateName} maxLength={80} autoFocus onChange={(e) => setDuplicateName(e.target.value)} data-testid="template-duplicate-name" />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={() => setDuplicateName(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={duplicate.isPending || duplicateName.trim().length < 2} data-testid="template-duplicate-confirm">
                {duplicate.isPending ? "Copying…" : "Create copy"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {confirm ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
          <div className="w-full max-w-md rounded-xl bg-card p-5 shadow-xl space-y-3">
            <h2 id="confirm-title" className="text-base font-semibold">
              {confirm.title}
            </h2>
            <p className="text-sm text-muted-foreground">{confirm.body}</p>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={() => setConfirm(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  confirm.action();
                  setConfirm(null);
                }}
                data-testid="confirm-ok"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
};
