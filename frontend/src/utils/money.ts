/** Parses a rupee amount with at most two decimals into paise; null when invalid. */
export const parseRupeesToMinor = (value: string): number | null => {
  const trimmed = value.trim();
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(trimmed)) return null;
  const [whole, frac = ""] = trimmed.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
};

export const formatRupees = (minor: number | null): string =>
  minor == null
    ? "—"
    : `₹${(minor / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
