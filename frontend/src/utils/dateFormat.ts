const pad = (n: number): string => String(n).padStart(2, "0");

const toValidDate = (value: Date | string | number | null | undefined): Date | null => {
  if (value == null || value === "") return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    const isoDateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (isoDateOnly) {
      const y = Number(isoDateOnly[1]);
      const m = Number(isoDateOnly[2]);
      const d = Number(isoDateOnly[3]);
      const dt = new Date(y, m - 1, d);
      return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? dt : null;
    }
  }
  const dt = new Date(value);
  return Number.isNaN(dt.getTime()) ? null : dt;
};

/** Formats a date value as `dd/mm/yyyy` (e.g. `23/12/2026`), or `—` if empty/invalid. */
export const formatDate = (value: Date | string | number | null | undefined): string => {
  const d = toValidDate(value);
  if (!d) return "—";
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};

/** Formats a date value as `dd/mm` (e.g. `23/12`) for compact chart axes. */
export const formatDateShort = (value: Date | string | number | null | undefined): string => {
  const d = toValidDate(value);
  if (!d) return "—";
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
};

/** Formats a date value as `dd/mm/yyyy, HH:mm` (24-hour clock), or `—` if empty/invalid. */
export const formatDateTime = (value: Date | string | number | null | undefined): string => {
  const d = toValidDate(value);
  if (!d) return "—";
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Formats a date value as `dd/mm/yyyy, HH:mm:ss` (24-hour clock), or `—` if empty/invalid. */
export const formatDateTimeWithSeconds = (value: Date | string | number | null | undefined): string => {
  const d = toValidDate(value);
  if (!d) return "—";
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

/** Formats time as `HH:mm` (24-hour clock), or `—` if empty/invalid. */
export const formatTime = (value: Date | string | number | null | undefined): string => {
  const d = toValidDate(value);
  if (!d) return "—";
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
