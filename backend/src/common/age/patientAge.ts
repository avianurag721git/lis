export const AGE_UNITS = ["DAYS", "MONTHS", "YEARS"] as const;
export type AgeUnit = (typeof AGE_UNITS)[number];

export type PatientAgeInput = {
  dateOfBirth?: string | null;
  ageValue?: number | null;
  ageUnit?: AgeUnit | null;
  ageYears?: number | null;
};

export type ResolvedPatientAge = {
  dateOfBirth: string | null;
  ageValue: number | null;
  ageUnit: AgeUnit | null;
  ageDays: number | null;
  ageYears: number | null;
  ageDisplay: string | null;
  ageCompact: string | null;
};

const DAYS_PER_YEAR = 365.25;
const DAYS_PER_MONTH = 30.4375;
const NEONATE_DAYS = 28;
const INFANT_DAYS = 730;

const pad = (n: number): string => String(n).padStart(2, "0");

export const toIsoDate = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Coerce pg Date / ISO string to YYYY-MM-DD. Never use String(date).slice(0,10). */
export const coerceIsoDate = (value: Date | string | null | undefined): string | null => {
  if (value == null || value === "") return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    // node-pg DATE values are UTC midnight — use UTC parts to avoid locale year corruption
    return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
  }
  const raw = String(value).trim();
  const isoPrefix = /^(\d{4}-\d{2}-\d{2})/.exec(raw);
  if (isoPrefix) return isoPrefix[1]!;
  // Refuse non-ISO free-form strings (e.g. "Thu Jan 15" → wrong year in V8)
  return null;
};

export const parseIsoDate = (raw: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const dt = new Date(year, month - 1, day);
  if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) {
    return null;
  }
  return dt;
};

export const formatIsoDateDisplay = (dob: string | null | undefined): string => {
  if (!dob) return "—";
  const d = parseIsoDate(dob);
  if (!d) return dob;
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

const startOfLocalDay = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export const daysBetweenUtc = (from: Date, to: Date): number => {
  const a = startOfLocalDay(from).getTime();
  const b = startOfLocalDay(to).getTime();
  return Math.floor((b - a) / 86_400_000);
};

const unitMax = (unit: AgeUnit): number => {
  if (unit === "DAYS") return 43800;
  if (unit === "MONTHS") return 1440;
  return 120;
};

export const ageDaysFromUnit = (value: number, unit: AgeUnit): number => {
  if (unit === "DAYS") return value;
  if (unit === "MONTHS") return Math.round(value * DAYS_PER_MONTH);
  return Math.round(value * DAYS_PER_YEAR);
};

/**
 * Whole years for an age-in-days produced by `ageDaysFromUnit` or `normalizedAgeDaysFromDob`.
 * `round(Y × 365.25)` can sit up to 0.25 day below Y × 365.25 (41 y → 14975 d), so a plain
 * floor would report Y − 1; the half-day offset makes the round trip exact.
 */
export const yearsFromAgeDays = (ageDays: number): number => Math.floor((ageDays + 0.5) / DAYS_PER_YEAR);

/** AAP / LIS display: days for neonates, months for infants, years thereafter. */
export const displayPartsFromAgeDays = (ageDays: number): { value: number; unit: AgeUnit } => {
  if (ageDays < NEONATE_DAYS) return { value: Math.max(0, ageDays), unit: "DAYS" };
  if (ageDays < INFANT_DAYS) return { value: Math.max(1, Math.round(ageDays / DAYS_PER_MONTH)), unit: "MONTHS" };
  return { value: Math.max(1, yearsFromAgeDays(ageDays)), unit: "YEARS" };
};

/** Completed calendar years, matching Postgres `age()` (a 29 Feb birthday completes on 1 Mar in common years). */
export const completedYears = (dob: Date, asOf: Date): number => {
  let years = asOf.getFullYear() - dob.getFullYear();
  if (asOf.getMonth() < dob.getMonth() || (asOf.getMonth() === dob.getMonth() && asOf.getDate() < dob.getDate())) {
    years -= 1;
  }
  return years;
};

/** Completed calendar months. */
export const completedMonths = (dob: Date, asOf: Date): number => {
  let months = (asOf.getFullYear() - dob.getFullYear()) * 12 + (asOf.getMonth() - dob.getMonth());
  if (asOf.getDate() < dob.getDate()) months -= 1;
  return months;
};

/** `dob + years`, clamping 29 Feb to 28 Feb like Postgres `date + interval 'N years'`. */
const addYearsClamped = (dob: Date, years: number): Date => {
  const d = new Date(dob.getFullYear() + years, dob.getMonth(), dob.getDate());
  return d.getMonth() === dob.getMonth() ? d : new Date(dob.getFullYear() + years, dob.getMonth() + 1, 0);
};

/**
 * Age in days on the same scale as reference-range bounds (`round(years × 365.25)`), so a patient
 * enters an "18 years and over" range exactly on their 18th birthday regardless of leap days.
 * Mirrored in SQL by `PATIENT_AGE_DAYS_SQL` in lab-results.
 */
export const normalizedAgeDaysFromDob = (dob: Date, asOf: Date): number => {
  const years = completedYears(dob, asOf);
  const sinceAnniversary = daysBetweenUtc(addYearsClamped(dob, years), asOf);
  return Math.round(years * DAYS_PER_YEAR) + Math.min(Math.max(sinceAnniversary, 0), 364);
};

/** Calendar display for a known date of birth. */
export const displayPartsFromDob = (dob: Date, asOf: Date): { value: number; unit: AgeUnit } => {
  const days = daysBetweenUtc(dob, asOf);
  if (days < NEONATE_DAYS) return { value: Math.max(0, days), unit: "DAYS" };
  const years = completedYears(dob, asOf);
  if (years < 2) return { value: Math.max(1, completedMonths(dob, asOf)), unit: "MONTHS" };
  return { value: years, unit: "YEARS" };
};

const unitLabel = (value: number, unit: AgeUnit, compact: boolean): string => {
  if (compact) {
    if (unit === "DAYS") return `${value}D`;
    if (unit === "MONTHS") return `${value}M`;
    return `${value}Y`;
  }
  if (unit === "DAYS") return value === 1 ? "1 day" : `${value} days`;
  if (unit === "MONTHS") return value === 1 ? "1 month" : `${value} months`;
  return value === 1 ? "1 year" : `${value} years`;
};

export const formatAgeFromDays = (ageDays: number | null | undefined, compact = false): string | null => {
  if (ageDays == null || ageDays < 0 || !Number.isFinite(ageDays)) return null;
  const parts = displayPartsFromAgeDays(ageDays);
  return unitLabel(parts.value, parts.unit, compact);
};

export const formatAgeRecord = (
  input: {
    dateOfBirth?: string | null;
    ageDays?: number | null;
    ageValue?: number | null;
    ageUnit?: AgeUnit | null;
    ageYears?: number | null;
  },
  opts?: { compact?: boolean; asOf?: Date }
): string | null => {
  const compact = opts?.compact ?? false;
  const resolved = resolvePatientAge(
    {
      dateOfBirth: input.dateOfBirth ?? null,
      ageValue: input.ageValue ?? null,
      ageUnit: input.ageUnit ?? null,
      ageYears: input.ageYears ?? null
    },
    opts?.asOf
  );
  if (resolved.dateOfBirth) return compact ? resolved.ageCompact : resolved.ageDisplay;
  if (resolved.ageDays != null) return formatAgeFromDays(resolved.ageDays, compact);
  if (input.ageDays != null) return formatAgeFromDays(input.ageDays, compact);
  return null;
};

export type AgeResolveErrorCode = "INVALID_DOB" | "FUTURE_DOB" | "AGE_TOO_LARGE" | "INVALID_AGE";

const fail = (code: AgeResolveErrorCode, message: string): never => {
  throw Object.assign(new Error(message), { code });
};

export const resolvePatientAge = (input: PatientAgeInput, asOf: Date = new Date()): ResolvedPatientAge => {
  const empty: ResolvedPatientAge = {
    dateOfBirth: null,
    ageValue: null,
    ageUnit: null,
    ageDays: null,
    ageYears: null,
    ageDisplay: null,
    ageCompact: null
  };

  const dobRaw = input.dateOfBirth?.trim() || null;
  if (dobRaw) {
    const dob = parseIsoDate(dobRaw);
    if (!dob) {
      fail("INVALID_DOB", "Date of birth is invalid");
    }
    const days = daysBetweenUtc(dob!, asOf);
    if (days < 0) {
      fail("FUTURE_DOB", "Date of birth cannot be in the future");
    }
    if (days > unitMax("DAYS")) {
      fail("AGE_TOO_LARGE", "Date of birth is out of range");
    }
    const display = displayPartsFromDob(dob!, asOf);
    return {
      dateOfBirth: toIsoDate(dob!),
      ageValue: display.value,
      ageUnit: display.unit,
      ageDays: normalizedAgeDaysFromDob(dob!, asOf),
      ageYears: completedYears(dob!, asOf),
      ageDisplay: unitLabel(display.value, display.unit, false),
      ageCompact: unitLabel(display.value, display.unit, true)
    };
  }

  const unit = input.ageUnit ?? (input.ageYears != null && input.ageValue == null ? "YEARS" : null);
  const value = input.ageValue ?? (unit === "YEARS" ? input.ageYears : null);
  if (value == null || unit == null) {
    if (input.ageYears != null) {
      const days = ageDaysFromUnit(input.ageYears, "YEARS");
      return {
        ...empty,
        ageValue: input.ageYears,
        ageUnit: "YEARS",
        ageDays: days,
        ageYears: input.ageYears,
        ageDisplay: formatAgeFromDays(days, false),
        ageCompact: formatAgeFromDays(days, true)
      };
    }
    return empty;
  }

  if (!Number.isInteger(value) || value < 0 || value > unitMax(unit)) {
    fail("INVALID_AGE", "Age is out of range for the selected unit");
  }

  const days = ageDaysFromUnit(value, unit);
  return {
    dateOfBirth: null,
    ageValue: value,
    ageUnit: unit,
    ageDays: days,
    ageYears: unit === "YEARS" ? value : unit === "MONTHS" ? Math.floor(value / 12) : yearsFromAgeDays(days),
    ageDisplay: formatAgeFromDays(days, false),
    ageCompact: formatAgeFromDays(days, true)
  };
};

export const ageResolveErrorCode = (err: unknown): AgeResolveErrorCode | null => {
  if (err && typeof err === "object" && "code" in err) {
    const code = (err as { code?: string }).code;
    if (code === "INVALID_DOB" || code === "FUTURE_DOB" || code === "AGE_TOO_LARGE" || code === "INVALID_AGE") {
      return code;
    }
  }
  return null;
};
