import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CatalogTestsManager } from "../features/catalog/CatalogTestsManager";
import { parseRupeesToMinor } from "../utils/money";
import { apiErrorMessage } from "../features/b2b/walletTopup";
import { ONBOARDING_QUERY_KEY } from "../modules/tenant/onboarding.service";
import {
  catalogApi,
  Department,
  Gender,
  Parameter,
  RangeRule,
  Test,
  TestParameter,
} from "../modules/catalog/catalog.service";
import {
  Building2,
  ChevronRight,
  FlaskConical,
  Link2,
  Plus,
  Ruler,
  Save,
  TestTubes,
  Trash2,
  X,
} from "lucide-react";

/* ───────────────────────── types / helpers ──────────────────────── */

type DraftRule = Omit<RangeRule, "id">;

const emptyRule = (): DraftRule => ({
  gender: "ALL",
  ageMin: null,
  ageMax: null,
  normalMin: null,
  normalMax: null,
});

/* ───────────────────────── tiny sub-components ──────────────────── */

/** A rounded step number badge */
const StepBadge = ({
  n,
  active = false,
}: {
  n: number;
  active?: boolean;
}): JSX.Element => (
  <span
    className={`
      inline-flex items-center justify-center h-7 w-7 rounded-full text-xs font-bold shrink-0 transition-colors
      ${
        active
          ? "bg-primary text-primary-foreground shadow-md shadow-primary/25"
          : "bg-muted text-muted-foreground"
      }
    `}
  >
    {n}
  </span>
);

/** Step divider arrow */
const StepArrow = (): JSX.Element => (
  <ChevronRight className="h-4 w-4 text-muted-foreground/40 shrink-0 hidden sm:block" />
);

/** Form section card wrapper */
const SectionCard = ({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}): JSX.Element => (
  <div
    className={`rounded-xl border border-border bg-card text-card-foreground p-5 shadow-sm ${className}`}
  >
    {children}
  </div>
);

/** Inline toast-like message */
const Toast = ({
  msg,
  isError,
  onDismiss,
}: {
  msg: string;
  isError: boolean;
  onDismiss: () => void;
}): JSX.Element | null => {
  if (!msg) return null;
  return (
    <div
      role={isError ? "alert" : "status"}
      className={`flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium animate-fade-up ${
        isError
          ? "border-medical-rose/30 bg-medical-rose/10 text-medical-rose"
          : "border-medical-emerald/30 bg-medical-emerald/10 text-medical-emerald"
      }`}
    >
      <span className="flex-1">{msg}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss message"
        className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};

/* ───────────────────── shared input / select styling ────────────── */

const inputCls =
  "w-full rounded-lg border border-border bg-canvas-subtle/60 px-3 py-2.5 text-sm text-foreground shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary/50 disabled:opacity-50 disabled:cursor-not-allowed";

const selectCls = inputCls;

const btnPrimary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-4 py-2.5 text-sm font-medium shadow-sm hover:brightness-110 active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none";

const btnSecondary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-card text-foreground px-4 py-2.5 text-sm font-medium shadow-sm hover:bg-muted transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none";

const btnDanger =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-medical-rose/30 text-medical-rose bg-medical-rose/5 px-3 py-2 text-sm font-medium hover:bg-medical-rose/15 transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none";

const btnGhost =
  "inline-flex items-center justify-center gap-1 rounded-md text-sm font-medium text-primary hover:bg-primary/10 px-2 py-1.5 transition-colors";

/* ═══════════════════════════ MAIN COMPONENT ═══════════════════════ */

export const CatalogPage = (): JSX.Element => {
  /* ── state ── */
  const [departments, setDepartments] = useState<Department[]>([]);
  const [tests, setTests] = useState<Test[]>([]);
  const [assignedParameters, setAssignedParameters] = useState<
    TestParameter[]
  >([]);
  const [allParameters, setAllParameters] = useState<Parameter[]>([]);

  const [departmentId, setDepartmentId] = useState<string>("");
  const [testId, setTestId] = useState<string>("");
  const [parameterId, setParameterId] = useState<string>("");
  const [assignParameterId, setAssignParameterId] = useState<string>("");

  const [rules, setRules] = useState<DraftRule[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsgText] = useState<string>("");
  const [msgIsError, setMsgIsError] = useState(false);
  const setMsg = (text: string): void => {
    setMsgText(text);
    setMsgIsError(false);
  };
  const failMsg = (err: unknown, fallback: string): void => {
    setMsgText(apiErrorMessage(err, fallback));
    setMsgIsError(true);
  };
  const qc = useQueryClient();
  const refreshCatalogViews = (): void => {
    void qc.invalidateQueries({ queryKey: ["catalog-tests"] });
    void qc.invalidateQueries({ queryKey: ONBOARDING_QUERY_KEY });
  };

  const [newDepartmentName, setNewDepartmentName] = useState<string>("");
  const [newTestName, setNewTestName] = useState<string>("");
  const [newTestCode, setNewTestCode] = useState<string>("");
  const [newTestPrice, setNewTestPrice] = useState<string>("");
  const [newTestSample, setNewTestSample] = useState<string>("BLOOD");
  const [newTestTube, setNewTestTube] = useState<string>("PURPLE");
  const [newTestTat, setNewTestTat] = useState<string>("");
  const [newParameterName, setNewParameterName] = useState<string>("");
  const [newParameterUnit, setNewParameterUnit] = useState<string>("");

  /* ── data loaders ── */
  /*
   * Selections drive writes (assign parameter, save ranges), so a late response must never replace what the
   * user picked: loaders ignore stale responses and keep the current choice when it is still valid.
   */
  const testIdRef = useRef(testId);
  testIdRef.current = testId;

  useEffect(() => {
    let stale = false;
    const load = async (): Promise<void> => {
      try {
        const deps = await catalogApi.listDepartments();
        if (stale) return;
        setDepartments(deps);
        setDepartmentId((prev) => (deps.some((d) => d.id === prev) ? prev : deps.at(0)?.id ?? ""));
      } catch {
        if (!stale) setDepartments([]);
      }
    };
    void load();
    return () => {
      stale = true;
    };
  }, []);

  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        const p = await catalogApi.listAllParameters();
        setAllParameters(p);
      } catch {
        setAllParameters([]);
      }
    };
    void load();
  }, []);

  useEffect(() => {
    let stale = false;
    const load = async (): Promise<void> => {
      if (!departmentId) {
        setTests([]);
        setTestId("");
        return;
      }
      try {
        const t = await catalogApi.listTests(departmentId);
        if (stale) return;
        setTests(t);
        setTestId((prev) => (t.some((x) => x.id === prev) ? prev : t.at(0)?.id ?? ""));
      } catch {
        if (!stale) setTests([]);
      }
    };
    void load();
    return () => {
      stale = true;
    };
  }, [departmentId]);

  useEffect(() => {
    let stale = false;
    const load = async (): Promise<void> => {
      if (!testId) {
        setAssignedParameters([]);
        setParameterId("");
        return;
      }
      try {
        const p = await catalogApi.listParameters(testId);
        if (stale) return;
        setAssignedParameters(p);
        setParameterId((prev) => (p.some((x) => x.id === prev) ? prev : p.at(0)?.id ?? ""));
      } catch {
        if (!stale) setAssignedParameters([]);
      }
    };
    void load();
    return () => {
      stale = true;
    };
  }, [testId]);

  useEffect(() => {
    let stale = false;
    const load = async (): Promise<void> => {
      if (!parameterId) {
        setRules([]);
        return;
      }
      try {
        const existing = await catalogApi.listRanges(parameterId);
        if (stale) return;
        setRules(
          existing.length > 0
            ? existing.map((r) => ({
                gender: r.gender,
                ageMin: r.ageMin,
                ageMax: r.ageMax,
                normalMin: r.normalMin,
                normalMax: r.normalMax,
              }))
            : [emptyRule()]
        );
      } catch {
        if (!stale) setRules([emptyRule()]);
      }
    };
    void load();
    return () => {
      stale = true;
    };
  }, [parameterId]);

  const selectedParameter = useMemo(
    () =>
      allParameters.find((p) => p.id === parameterId) ??
      assignedParameters.find((p) => p.id === parameterId) ??
      null,
    [allParameters, assignedParameters, parameterId]
  );

  /* ── handlers ── */
  const createDepartment = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    try {
      const dep = await catalogApi.createDepartment(newDepartmentName);
      setDepartments((prev) => {
        const exists = prev.some((d) => d.id === dep.id);
        return exists
          ? prev
          : [...prev, dep].sort((a, b) => a.name.localeCompare(b.name));
      });
      setDepartmentId(dep.id);
      setNewDepartmentName("");
      setMsg("Department created.");
      refreshCatalogViews();
    } catch (err) {
      failMsg(err, "Department create failed.");
    } finally {
      setBusy(false);
    }
  };

  const createTest = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!departmentId) return;
    const priceMinor = newTestPrice.trim() === "" ? 0 : parseRupeesToMinor(newTestPrice);
    if (priceMinor == null) {
      failMsg(null, "Enter a valid price in rupees, e.g. 350 or 350.50");
      return;
    }
    const tat = newTestTat.trim() === "" ? null : Number(newTestTat);
    if (tat != null && (!Number.isInteger(tat) || tat < 1 || tat > 2160)) {
      failMsg(null, "Turnaround must be a whole number of hours between 1 and 2160");
      return;
    }
    setBusy(true);
    setMsg("");
    try {
      const t = await catalogApi.createTest(departmentId, {
        name: newTestName,
        code: newTestCode || null,
        priceMinor,
        sampleType: newTestSample,
        tubeColor: newTestTube,
        turnaroundHours: tat,
      });
      setTests((prev) => {
        const exists = prev.some((x) => x.id === t.id);
        return exists
          ? prev
          : [...prev, t].sort((a, b) => a.name.localeCompare(b.name));
      });
      setTestId(t.id);
      setNewTestName("");
      setNewTestCode("");
      setNewTestPrice("");
      setNewTestTat("");
      setMsg(priceMinor > 0 ? "Test created." : "Test created. Set a price before it can be booked.");
      refreshCatalogViews();
    } catch (err) {
      failMsg(err, "Test create failed.");
    } finally {
      setBusy(false);
    }
  };

  const createParameter = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    try {
      const p = await catalogApi.createParameter({
        name: newParameterName,
        unit: newParameterUnit || null,
        valueType: "NUMERIC",
      });
      setAllParameters((prev) =>
        [...prev, p].sort((a, b) => a.name.localeCompare(b.name))
      );
      setAssignParameterId(p.id);
      setNewParameterName("");
      setNewParameterUnit("");
      setMsg("Parameter created. Assign it to a test in Step 4.");
    } catch (err) {
      failMsg(err, "Parameter create failed.");
    } finally {
      setBusy(false);
    }
  };

  const assignParameter = async (): Promise<void> => {
    if (!testId || !assignParameterId) return;
    const targetTestId = testId;
    setBusy(true);
    setMsg("");
    try {
      await catalogApi.assignParameter(targetTestId, {
        parameterId: assignParameterId,
      });
      const updated = await catalogApi.listParameters(targetTestId);
      if (testIdRef.current === targetTestId) {
        setAssignedParameters(updated);
        setParameterId(assignParameterId);
      }
      const assignedName = allParameters.find((p) => p.id === assignParameterId)?.name ?? "Parameter";
      const testName = tests.find((t) => t.id === targetTestId)?.name ?? "the test";
      setAssignParameterId("");
      setMsg(`${assignedName} assigned to ${testName}.`);
      refreshCatalogViews();
    } catch (err) {
      failMsg(err, "Assign failed.");
    } finally {
      setBusy(false);
    }
  };

  const unassignParameter = async (pId: string): Promise<void> => {
    if (!testId) return;
    const targetTestId = testId;
    setBusy(true);
    setMsg("");
    try {
      await catalogApi.unassignParameter(targetTestId, pId);
      const updated = await catalogApi.listParameters(targetTestId);
      if (testIdRef.current === targetTestId) {
        setAssignedParameters(updated);
        if (parameterId === pId) setParameterId(updated.at(0)?.id ?? "");
      }
      setMsg("Removed.");
      refreshCatalogViews();
    } catch (err) {
      failMsg(err, "Remove failed.");
    } finally {
      setBusy(false);
    }
  };

  const save = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    try {
      await catalogApi.replaceRanges(parameterId, rules);
      setMsg("Ranges saved.");
    } catch (err) {
      failMsg(err, "Save failed.");
    } finally {
      setBusy(false);
    }
  };

  /* ═══════════════════════════ RENDER ══════════════════════════════ */
  return (
    <section className="page-shell space-y-6">
      {/* ── Page header ── */}
      <div className="page-head">
        <h1 className="page-title flex items-center gap-2.5">
          <FlaskConical className="h-6 w-6 text-primary" aria-hidden />
          Test Catalog Setup
        </h1>
        <p className="page-subtitle mt-1">
          Follow the steps below: create a{" "}
          <strong className="text-foreground">Department</strong>, then a{" "}
          <strong className="text-foreground">Test</strong>, add{" "}
          <strong className="text-foreground">Parameters</strong>, assign them,
          and set <strong className="text-foreground">normal ranges</strong>.
        </p>
      </div>

      {/* ── Step progress bar ── */}
      <div className="flex items-center gap-2 px-1 flex-wrap">
        <StepBadge n={1} active />
        <span className="text-xs font-medium text-foreground">Department</span>
        <StepArrow />
        <StepBadge n={2} />
        <span className="text-xs font-medium text-foreground">Test</span>
        <StepArrow />
        <StepBadge n={3} />
        <span className="text-xs font-medium text-foreground">Parameter</span>
        <StepArrow />
        <StepBadge n={4} />
        <span className="text-xs font-medium text-foreground">Assign</span>
        <StepArrow />
        <StepBadge n={5} />
        <span className="text-xs font-medium text-foreground">Ranges</span>
      </div>

      {/* ── Toast ── */}
      <Toast msg={msg} isError={msgIsError} onDismiss={() => setMsg("")} />

      <CatalogTestsManager departments={departments} />

      {/* ━━━ STEP 1-3: Create master data ━━━ */}
      <SectionCard>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <span className="inline-flex items-center gap-1 text-xs bg-primary/10 text-primary px-2.5 py-0.5 rounded-full font-bold">
              Steps 1–3
            </span>
            Create master data
          </h2>
          <span className="text-xs text-muted-foreground">
            Build your catalog hierarchy: Department → Test Panel → Parameter
          </span>
        </div>

        <div className="grid gap-5 md:grid-cols-3">
          {/* — Step 1: Department — */}
          <div className="flex flex-col justify-between rounded-xl border border-border/80 bg-muted/20 p-4 shadow-sm hover:border-primary/30 transition-colors">
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-primary/15 text-xs font-bold text-primary">
                  1
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                    <Building2 className="h-4 w-4 text-primary" aria-hidden />
                    Department Master
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Define lab section
                  </p>
                </div>
              </div>

              <form id="create-dept-form" onSubmit={(e) => void createDepartment(e)} className="space-y-2 pt-1">
                <div>
                  <label htmlFor="catalog-new-department" className="text-xs font-medium text-muted-foreground mb-1 block">
                    Department Name
                  </label>
                  <input
                    id="catalog-new-department"
                    className={inputCls}
                    value={newDepartmentName}
                    onChange={(e) => setNewDepartmentName(e.target.value)}
                    placeholder="e.g. Hematology"
                  />
                </div>
              </form>
            </div>

            <button
              form="create-dept-form"
              type="submit"
              className={`${btnPrimary} w-full mt-4`}
              disabled={busy || !newDepartmentName.trim()}
            >
              <Plus className="h-4 w-4" aria-hidden />
              Create Department
            </button>
          </div>

          {/* — Step 2: Test — */}
          <div className="flex flex-col justify-between rounded-xl border border-border/80 bg-muted/20 p-4 shadow-sm hover:border-primary/30 transition-colors">
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-primary/15 text-xs font-bold text-primary">
                  2
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                    <TestTubes className="h-4 w-4 text-primary" aria-hidden />
                    Test Panel Master
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Created inside selected department
                  </p>
                </div>
              </div>

              <form id="create-test-form" onSubmit={(e) => void createTest(e)} className="space-y-2.5 pt-1">
                <div>
                  <label htmlFor="catalog-new-test-department" className="text-xs font-medium text-muted-foreground mb-1 block">
                    Target Department
                  </label>
                  <select
                    id="catalog-new-test-department"
                    className={selectCls}
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                    disabled={departments.length === 0}
                  >
                    {departments.length === 0 ? (
                      <option value="">No departments yet</option>
                    ) : (
                      departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="grid grid-cols-5 gap-2">
                  <div className="col-span-3">
                    <label htmlFor="catalog-new-test-name" className="text-xs font-medium text-muted-foreground mb-1 block">
                      Test Name
                    </label>
                    <input
                      id="catalog-new-test-name"
                      className={inputCls}
                      value={newTestName}
                      onChange={(e) => setNewTestName(e.target.value)}
                      placeholder="e.g. CBC"
                    />
                  </div>
                  <div className="col-span-2">
                    <label htmlFor="catalog-new-test-code" className="text-xs font-medium text-muted-foreground mb-1 block">
                      Code
                    </label>
                    <input
                      id="catalog-new-test-code"
                      className={inputCls}
                      value={newTestCode}
                      onChange={(e) => setNewTestCode(e.target.value)}
                      placeholder="TST_CBC"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-xs font-medium text-muted-foreground mb-1 block">Price (₹)</span>
                    <input
                      className={inputCls}
                      inputMode="decimal"
                      value={newTestPrice}
                      onChange={(e) => setNewTestPrice(e.target.value)}
                      placeholder="Set later"
                      data-testid="new-test-price"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-muted-foreground mb-1 block">TAT (hours)</span>
                    <input
                      className={inputCls}
                      inputMode="numeric"
                      value={newTestTat}
                      onChange={(e) => setNewTestTat(e.target.value)}
                      placeholder="Optional"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-muted-foreground mb-1 block">Sample</span>
                    <select className={selectCls} value={newTestSample} onChange={(e) => setNewTestSample(e.target.value)}>
                      {["BLOOD", "SERUM", "PLASMA", "URINE", "STOOL", "SWAB", "CSF", "OTHER"].map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-muted-foreground mb-1 block">Tube</span>
                    <select className={selectCls} value={newTestTube} onChange={(e) => setNewTestTube(e.target.value)}>
                      {["PURPLE", "GOLD", "RED", "GREY", "BLUE", "GREEN", "CONTAINER"].map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </form>
            </div>

            <button
              form="create-test-form"
              type="submit"
              className={`${btnPrimary} w-full mt-4`}
              disabled={busy || !departmentId || !newTestName.trim()}
            >
              <Plus className="h-4 w-4" aria-hidden />
              Create Test Panel
            </button>
          </div>

          {/* — Step 3: Parameter — */}
          <div className="flex flex-col justify-between rounded-xl border border-border/80 bg-muted/20 p-4 shadow-sm hover:border-primary/30 transition-colors">
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-primary/15 text-xs font-bold text-primary">
                  3
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                    <Ruler className="h-4 w-4 text-primary" aria-hidden />
                    Parameter Master
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Global analyte master list
                  </p>
                </div>
              </div>

              <form
                id="create-param-form"
                onSubmit={(e) => void createParameter(e)}
                className="space-y-2.5 pt-1"
              >
                <div className="grid grid-cols-5 gap-2">
                  <div className="col-span-3">
                    <label htmlFor="catalog-new-parameter-name" className="text-xs font-medium text-muted-foreground mb-1 block">
                      Parameter Name
                    </label>
                    <input
                      id="catalog-new-parameter-name"
                      className={inputCls}
                      value={newParameterName}
                      onChange={(e) => setNewParameterName(e.target.value)}
                      placeholder="e.g. Hemoglobin"
                    />
                  </div>
                  <div className="col-span-2">
                    <label htmlFor="catalog-new-parameter-unit" className="text-xs font-medium text-muted-foreground mb-1 block">
                      Unit
                    </label>
                    <input
                      id="catalog-new-parameter-unit"
                      className={inputCls}
                      value={newParameterUnit}
                      onChange={(e) => setNewParameterUnit(e.target.value)}
                      placeholder="g/dL"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Can be linked to any test panel in Step 4.
                </p>
              </form>
            </div>

            <button
              form="create-param-form"
              type="submit"
              className={`${btnPrimary} w-full mt-4`}
              disabled={busy || !newParameterName.trim()}
            >
              <Plus className="h-4 w-4" aria-hidden />
              Create Parameter
            </button>
          </div>
        </div>
      </SectionCard>

      {/* ━━━ STEP 4: Assign parameters ━━━ */}
      <SectionCard>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <span className="inline-flex items-center gap-1 text-xs bg-primary/10 text-primary px-2.5 py-0.5 rounded-full font-bold">
              Step 4
            </span>
            Assign parameters to a test panel
          </h2>
          <span className="text-xs text-muted-foreground">
            Link analytes to tests and select which one to calibrate ranges for
          </span>
        </div>

        {/* Selector row */}
        <div className="grid gap-4 sm:grid-cols-3 mb-6 p-4 rounded-xl bg-muted/20 border border-border">
          <label className="space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              1. Department
            </span>
            <select
              className={selectCls}
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
            >
              {departments.length === 0 ? (
                <option value="">No departments</option>
              ) : (
                departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              2. Test Panel
            </span>
            <select
              className={selectCls}
              value={testId}
              onChange={(e) => setTestId(e.target.value)}
            >
              {tests.length === 0 ? (
                <option value="">No tests in this department</option>
              ) : (
                tests.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} {t.code ? `(${t.code})` : ""}
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              3. Parameter for Step 5
            </span>
            <select
              className={selectCls}
              value={parameterId}
              onChange={(e) => setParameterId(e.target.value)}
              disabled={assignedParameters.length === 0}
            >
              {assignedParameters.length === 0 ? (
                <option value="">No parameters assigned yet</option>
              ) : (
                assignedParameters.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.unit ? `(${p.unit})` : ""}
                  </option>
                ))
              )}
            </select>
            <span className="text-[10px] text-muted-foreground block">
              Active parameter for configuring normal ranges below
            </span>
          </label>
        </div>

        {/* Assign action & table */}
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Form to assign */}
          <div className="space-y-3 rounded-xl border border-border/80 p-4 bg-muted/15 flex flex-col justify-between">
            <div className="space-y-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
                <Link2 className="h-4 w-4 text-primary" />
                Assign Global Parameter
              </span>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Choose an analyte from your master catalog to associate with{" "}
                <strong className="text-foreground">
                  {tests.find((t) => t.id === testId)?.name || "selected test"}
                </strong>
                .
              </p>
              <div className="pt-2">
                <label htmlFor="catalog-assign-parameter" className="text-xs font-medium text-muted-foreground mb-1 block">
                  Select Analyte
                </label>
                <select
                  id="catalog-assign-parameter"
                  className={selectCls}
                  value={assignParameterId}
                  onChange={(e) => setAssignParameterId(e.target.value)}
                  disabled={allParameters.length === 0}
                >
                  {allParameters.length === 0 ? (
                    <option value="">No parameters available (create one above)</option>
                  ) : (
                    <>
                      <option value="">Choose a parameter…</option>
                      {allParameters
                        .filter((p) => !assignedParameters.some((a) => a.id === p.id))
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} {p.unit ? `(${p.unit})` : ""}
                          </option>
                        ))}
                    </>
                  )}
                </select>
              </div>
            </div>

            <button
              type="button"
              className={`${btnPrimary} w-full mt-3`}
              onClick={() => void assignParameter()}
              disabled={busy || !testId || !assignParameterId}
            >
              <Link2 className="h-4 w-4" aria-hidden />
              Assign Parameter to Test
            </button>
          </div>

          {/* Assigned list table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Assigned Parameters ({assignedParameters.length})
              </span>
              <span className="text-[11px] text-muted-foreground">
                Click row to select for Step 5
              </span>
            </div>
            <div className="rounded-xl border border-border overflow-hidden bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-muted/40 border-b border-border">
                    <th className="text-left px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Name
                    </th>
                    <th className="text-left px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Unit
                    </th>
                    <th className="text-center px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground w-20">
                      Status
                    </th>
                    <th className="w-10 px-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {assignedParameters.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-4 py-8 text-center text-muted-foreground text-sm"
                      >
                        No parameters assigned to this test yet.
                      </td>
                    </tr>
                  ) : (
                    assignedParameters.map((p) => {
                      const isSelected = p.id === parameterId;
                      return (
                        <tr
                          key={p.assignmentId}
                          onClick={() => setParameterId(p.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? "bg-primary/10 font-medium"
                              : "hover:bg-muted/30"
                          }`}
                        >
                          <td className="px-3.5 py-2.5">{p.name}</td>
                          <td className="px-3.5 py-2.5 text-muted-foreground">
                            {p.unit ? (
                              <span className="inline-block px-2 py-0.5 text-xs rounded bg-muted/60 font-mono">
                                {p.unit}
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            {isSelected ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-primary text-primary-foreground">
                                Active
                              </span>
                            ) : (
                              <span className="text-[11px] text-muted-foreground">
                                Select
                              </span>
                            )}
                          </td>
                          <td
                            className="px-2 py-2 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              className="p-1.5 rounded-md hover:bg-medical-rose/10 text-muted-foreground hover:text-medical-rose transition-colors"
                              onClick={() => void unassignParameter(p.id)}
                              disabled={busy}
                              title="Remove"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </SectionCard>

      {/* ━━━ STEP 5: Normal ranges ━━━ */}
      <SectionCard>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-semibold flex items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs bg-primary/10 text-primary px-2.5 py-0.5 rounded-full font-bold">
                Step 5
              </span>
              Normal & Reference Ranges
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              Configuring demographic reference intervals for:{" "}
              {selectedParameter ? (
                <span className="font-semibold text-primary">
                  {selectedParameter.name}
                  {selectedParameter.unit ? ` (${selectedParameter.unit})` : ""}
                </span>
              ) : (
                <span className="italic text-muted-foreground">None selected (choose in Step 4)</span>
              )}
            </p>
          </div>
          {selectedParameter && (
            <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-primary/10 text-primary font-medium self-start sm:self-auto">
              Unit: {selectedParameter.unit || "None"}
            </span>
          )}
        </div>

        <form onSubmit={(e) => void save(e)}>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/50">
                  <th className="text-left px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Gender
                  </th>
                  <th className="text-left px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Age min
                  </th>
                  <th className="text-left px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Age max
                  </th>
                  <th className="text-left px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Normal min
                  </th>
                  <th className="text-left px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Normal max
                  </th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rules.map((r, idx) => (
                  <tr
                    key={idx}
                    className="hover:bg-muted/30 transition-colors"
                  >
                    <td className="px-3 py-2">
                      <select
                        className={`${selectCls} min-w-[100px]`}
                        value={r.gender}
                        onChange={(e) =>
                          setRules((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    gender: e.target.value as Gender,
                                  }
                                : x
                            )
                          )
                        }
                      >
                        <option value="ALL">All</option>
                        <option value="MALE">Male</option>
                        <option value="FEMALE">Female</option>
                        <option value="OTHER">Other</option>
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        className={`${inputCls} w-24`}
                        value={r.ageMin ?? ""}
                        onChange={(e) =>
                          setRules((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    ageMin:
                                      e.target.value === ""
                                        ? null
                                        : Number(e.target.value),
                                  }
                                : x
                            )
                          )
                        }
                        min={0}
                        max={120}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        className={`${inputCls} w-24`}
                        value={r.ageMax ?? ""}
                        onChange={(e) =>
                          setRules((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    ageMax:
                                      e.target.value === ""
                                        ? null
                                        : Number(e.target.value),
                                  }
                                : x
                            )
                          )
                        }
                        min={0}
                        max={120}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        step="any"
                        className={`${inputCls} w-28`}
                        value={r.normalMin ?? ""}
                        onChange={(e) =>
                          setRules((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    normalMin:
                                      e.target.value === ""
                                        ? null
                                        : Number(e.target.value),
                                  }
                                : x
                            )
                          )
                        }
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        step="any"
                        className={`${inputCls} w-28`}
                        value={r.normalMax ?? ""}
                        onChange={(e) =>
                          setRules((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    normalMax:
                                      e.target.value === ""
                                        ? null
                                        : Number(e.target.value),
                                  }
                                : x
                            )
                          )
                        }
                      />
                    </td>
                    <td className="px-2 py-2 text-center">
                      <button
                        type="button"
                        className="p-1.5 rounded-md hover:bg-medical-rose/10 text-muted-foreground hover:text-medical-rose transition-colors disabled:opacity-30"
                        onClick={() =>
                          setRules((prev) =>
                            prev.filter((_, i) => i !== idx)
                          )
                        }
                        disabled={rules.length <= 1}
                        title="Remove rule"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-3 mt-4">
            <button
              type="button"
              className={btnGhost}
              onClick={() => setRules((prev) => [...prev, emptyRule()])}
            >
              <Plus className="h-4 w-4" aria-hidden />
              Add rule
            </button>
            <div className="flex-1" />
            <button
              type="submit"
              className={btnPrimary}
              disabled={busy || !parameterId}
            >
              <Save className="h-4 w-4" aria-hidden />
              {busy ? "Saving…" : "Save ranges"}
            </button>
          </div>
        </form>
      </SectionCard>
    </section>
  );
};
