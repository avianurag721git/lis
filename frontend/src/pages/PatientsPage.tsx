import { FormEvent, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { sanitizeMobileInput } from "../utils/phone";
import {
  Calendar,
  CheckCircle2,
  Edit2,
  LineChart,
  Phone,
  Plus,
  RotateCcw,
  Search,
  ShoppingCart,
  User,
  UserPlus
} from "lucide-react";
import { Patient, PatientGender, patientsApi } from "../modules/patients/patients.service";
import { LongitudinalTrajectory } from "../features/patient-portal/LongitudinalTrajectory";
import { PatientAgeFields } from "../components/PatientAgeFields";
import { formatPatientAge, type AgeUnit } from "../utils/patientAge";

const genderOptions: Array<{ value: PatientGender; label: string }> = [
  { value: "MALE", label: "Male" },
  { value: "FEMALE", label: "Female" },
  { value: "OTHER", label: "Other" }
];

export const PatientsPage = (): JSX.Element => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [q, setQ] = useState<string>(() => searchParams.get("q") ?? "");
  const [patients, setPatients] = useState<Patient[]>([]);
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  const [status, setStatus] = useState<string>("");
  const [lastCreatedPatient, setLastCreatedPatient] = useState<Patient | null>(null);

  const [patientCode, setPatientCode] = useState<string>("");
  const [name, setName] = useState<string>("");
  const [phone, setPhone] = useState<string>("");
  const [gender, setGender] = useState<PatientGender | "">("");
  const [dateOfBirth, setDateOfBirth] = useState<string>("");
  const [ageValue, setAgeValue] = useState<string>("");
  const [ageUnit, setAgeUnit] = useState<AgeUnit>("YEARS");

  const [editingId, setEditingId] = useState<string>("");
  const [trajectoryPatientId, setTrajectoryPatientId] = useState<string>("");

  const load = async (query?: string): Promise<void> => {
    setError("");
    try {
      const rows = await patientsApi.list(query);
      setPatients(rows);
    } catch {
      setPatients([]);
      setError("Unable to load patients. Please try again.");
    }
  };

  useEffect(() => {
    const fromUrl = searchParams.get("q") ?? "";
    setQ(fromUrl);
    void load(fromUrl || undefined);
  }, [searchParams]);

  const selected = useMemo(() => patients.find((p) => p.id === editingId) ?? null, [patients, editingId]);

  const resetForm = (): void => {
    setEditingId("");
    setPatientCode("");
    setName("");
    setPhone("");
    setGender("");
    setDateOfBirth("");
    setAgeValue("");
    setAgeUnit("YEARS");
  };

  const beginEdit = (p: Patient): void => {
    setEditingId(p.id);
    setPatientCode(p.patientCode || p.uhid || "");
    setName(p.name);
    setPhone(p.phone ?? "");
    setGender(p.gender ?? "");
    setDateOfBirth(p.dateOfBirth ?? "");
    setAgeValue(p.ageValue != null ? String(p.ageValue) : p.ageYears != null ? String(p.ageYears) : "");
    setAgeUnit(p.ageUnit ?? "YEARS");
    setStatus("");
    setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setStatus("");
    try {
      if (editingId) {
        const updated = await patientsApi.update(editingId, {
          patientCode,
          name,
          phone: phone.trim() ? phone.trim() : null,
          gender: gender || null,
          dateOfBirth: dateOfBirth.trim() || null,
          ageValue: ageValue.trim() ? Number(ageValue) : null,
          ageUnit: ageValue.trim() || dateOfBirth.trim() ? ageUnit : null,
          ageYears: !dateOfBirth.trim() && ageUnit === "YEARS" && ageValue.trim() ? Number(ageValue) : null
        });
        setPatients((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
        setStatus("Patient updated successfully.");
        resetForm();
      } else {
        const created = await patientsApi.create({
          patientCode,
          name,
          phone: phone.trim() ? phone.trim() : null,
          gender: gender || null,
          dateOfBirth: dateOfBirth.trim() || null,
          ageValue: ageValue.trim() ? Number(ageValue) : null,
          ageUnit: ageValue.trim() || dateOfBirth.trim() ? ageUnit : null,
          ageYears: !dateOfBirth.trim() && ageUnit === "YEARS" && ageValue.trim() ? Number(ageValue) : null
        });
        setPatients((prev) => [created, ...prev]);
        setLastCreatedPatient(created);
        setStatus(`Patient "${created.name}" registered successfully.`);
        resetForm();
      }
    } catch (err) {
      const serverMessage = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(serverMessage ?? "Save failed. Patient code may already exist.");
    } finally {
      setBusy(false);
    }
  };

  const search = async (): Promise<void> => {
    setStatus("");
    await load(q.trim() || undefined);
  };

  const bookOrderForPatient = (p: Patient): void => {
    const code = p.uhid || p.patientCode || "";
    navigate(`/orders?patientId=${p.id}&patientCode=${encodeURIComponent(code)}`);
  };

  return (
    <section className="page-shell space-y-6">
      <div className="page-head">
        <h1 className="page-title flex items-center gap-2">
          <User className="h-6 w-6 text-primary" />
          Patient Registry & History
        </h1>
        <p className="page-subtitle">
          Register and manage clinical patient demographics, lookup historical records, view longitudinal trend trajectories, and launch orders.
        </p>
      </div>

      {lastCreatedPatient && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 shadow-sm animate-in fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-emerald-950 dark:text-emerald-200">
                  Patient Registered: <strong>{lastCreatedPatient.name}</strong> ({lastCreatedPatient.uhid || lastCreatedPatient.patientCode})
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Demographics saved. You can now immediately book clinical tests and print barcode stickers.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => bookOrderForPatient(lastCreatedPatient)}
              className="btn btn-primary btn-sm inline-flex items-center gap-1.5 self-start sm:self-auto shadow-sm"
            >
              <ShoppingCart size={14} />
              Book Test Order →
            </button>
          </div>
        </div>
      )}

      {/* Patient Form Card */}
      <div className="card shadow-sm">
        <div className="flex items-center justify-between border-b border-border pb-3 mb-4">
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-primary" />
            {editingId ? "Edit Patient Details" : "Register New Patient"}
          </h2>
          {editingId && (
            <span className="text-xs bg-amber-500/10 text-amber-600 dark:text-amber-400 px-2 py-0.5 rounded font-medium">
              Editing mode
            </span>
          )}
        </div>

        {error ? <p className="status-error mb-4">{error}</p> : null}
        {status ? <p className="status-ok mb-4">{status}</p> : null}

        <form onSubmit={(e) => void submit(e)}>
          <div className="form-grid">
            <label className="form-label">
              Patient code / UHID
              <input
                value={patientCode}
                onChange={(e) => setPatientCode(e.target.value)}
                placeholder="e.g. PAT-001 or UHID"
                className="form-control"
                required
              />
            </label>
            <label className="form-label">
              Full name
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Patient full name"
                className="form-control"
                required
              />
            </label>
            <label className="form-label">
              Mobile number (10 digits, optional)
              <input
                value={phone}
                onChange={(e) => setPhone(sanitizeMobileInput(e.target.value))}
                inputMode="numeric"
                minLength={10}
                maxLength={10}
                pattern="\d{10}"
                placeholder="10-digit mobile"
                className="form-control"
              />
            </label>
            <label className="form-label">
              Gender
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as PatientGender | "")}
                className="form-control"
              >
                <option value="">Select gender</option>
                {genderOptions.map((g) => (
                  <option key={g.value} value={g.value}>
                    {g.label}
                  </option>
                ))}
              </select>
            </label>
            <PatientAgeFields
              dateOfBirth={dateOfBirth}
              ageValue={ageValue}
              ageUnit={ageUnit}
              onDateOfBirthChange={setDateOfBirth}
              onAgeValueChange={setAgeValue}
              onAgeUnitChange={setAgeUnit}
              controlClassName="form-control"
            />
          </div>

          <div className="flex items-center gap-3 mt-5 pt-3 border-t border-border">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? (editingId ? "Saving…" : "Registering…") : editingId ? "Save Changes" : "Register Patient"}
            </button>
            {editingId ? (
              <button type="button" onClick={resetForm} className="btn btn-secondary" disabled={busy}>
                Cancel
              </button>
            ) : null}
          </div>
        </form>
      </div>

      {/* Patients Directory Card */}
      <div className="card shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-foreground">Registered Patients Directory</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Search by name, UHID, or mobile phone. Launch instant test bookings or view trajectory graphs.
            </p>
          </div>
          <span className="text-xs text-muted-foreground bg-muted px-2.5 py-1 rounded-full font-medium self-start sm:self-auto">
            {patients.length} patient{patients.length === 1 ? "" : "s"} found
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search by code, UHID, full name, phone number…"
              className="form-control pl-9"
              onKeyDown={(e) => {
                if (e.key === "Enter") void search();
              }}
            />
          </div>
          <button type="button" onClick={() => void search()} className="btn btn-primary" disabled={busy}>
            Search
          </button>
          <button
            type="button"
            onClick={() => {
              setQ("");
              void load();
            }}
            className="btn btn-secondary"
            disabled={busy}
            title="Reset search"
          >
            <RotateCcw size={14} />
          </button>
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Code / UHID</th>
                <th>Patient Name</th>
                <th>Phone</th>
                <th>Gender</th>
                <th>Age</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {patients.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-muted text-center py-8">
                    No patients found matching your search.
                  </td>
                </tr>
              ) : (
                patients.map((p) => (
                  <tr key={p.id} className="hover:bg-muted/40 transition-colors">
                    <td>
                      <span className="font-mono font-medium text-xs text-primary bg-primary/10 px-2 py-0.5 rounded">
                        {p.uhid || p.patientCode}
                      </span>
                    </td>
                    <td className="font-medium text-foreground">{p.name}</td>
                    <td>
                      {p.phone ? (
                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                          <Phone size={12} className="shrink-0" />
                          {p.phone}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td>
                      {p.gender ? (
                        <span className="text-xs uppercase font-medium">{p.gender}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td>{formatPatientAge(p) ?? "—"}</td>
                    <td>
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => bookOrderForPatient(p)}
                          className="btn btn-primary btn-sm inline-flex items-center gap-1 text-xs py-1 px-2.5 shadow-sm"
                          title="Book tests for this patient"
                        >
                          <ShoppingCart size={13} />
                          <span>Book Order</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => beginEdit(p)}
                          className="btn btn-secondary btn-sm inline-flex items-center gap-1 text-xs py-1 px-2"
                          title="Edit patient demographics"
                        >
                          <Edit2 size={12} />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTrajectoryPatientId(p.id)}
                          className={`btn btn-sm inline-flex items-center gap-1 text-xs py-1 px-2 ${
                            trajectoryPatientId === p.id ? "btn-primary" : "btn-secondary"
                          }`}
                          title="View longitudinal biomarker trajectory"
                        >
                          <LineChart size={12} />
                          <span>Trajectory</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {trajectoryPatientId ? (
        <div className="card shadow-sm animate-in fade-in">
          <div className="flex items-center justify-between border-b border-border pb-3 mb-4">
            <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
              <LineChart className="h-5 w-5 text-primary" />
              Biomarker Trajectory Analysis
            </h2>
            <button
              type="button"
              onClick={() => setTrajectoryPatientId("")}
              className="text-xs text-muted-foreground hover:text-foreground underline"
            >
              Close Trajectory
            </button>
          </div>
          <LongitudinalTrajectory
            patientId={trajectoryPatientId}
            {...(() => {
              const patient = patients.find((p) => p.id === trajectoryPatientId);
              return patient?.name ? { patientName: patient.name } : {};
            })()}
          />
        </div>
      ) : null}
    </section>
  );
};
