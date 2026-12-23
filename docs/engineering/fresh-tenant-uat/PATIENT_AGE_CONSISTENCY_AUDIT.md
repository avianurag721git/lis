# Patient age consistency audit

Defects: D18 (41 in booking, 40 stored, 40.999… in result entry), D19 ("40 Y ears" in the PDF).

## Root cause

An age entered in years was converted to days as `round(years × 365.25)` and converted back with `floor(days / 365.25)`. The round trip lost a year at some ages. The result grid printed the raw floating value.

## Rules now

1. If a date of birth is present, it is the source of truth. Age is calendar math (completed years, then months under 2 years, then days), not division by 365.25.
2. An age entered in years is stored as that integer (`ageYears`). It is never recomputed from days.
3. Displayed ages are always integers with a unit: compact (`40Y`, `6M`, `5D`) in result entry and pathologist screens, and long (`40 years`) elsewhere. The PDF uses the same resolved value.
4. Reference-range selection uses normalized age in days, consistently derived from the same source.
5. eGFR (CKD-EPI 2021) uses the integer completed-years age. The `lab-happy-path` spec checks 97.575 for a 40-year-old male with creatinine 1.0.
6. In the booking form, entering a DOB locks the age field to the derived value.

## Verification

- Unit: `patientAge.test.ts`, covering birthday boundaries, leap days, the years round trip and display formatting.
- Final UAT section G: the synthetic patient's DOB is set so that they turn 41 tomorrow. Checks:
  - Booking shows 40.
  - Result entry shows 40 and no `40.9…` value.
  - The issued PDF text shows 40 Y, with no `40.9…` and no 41 Y.
