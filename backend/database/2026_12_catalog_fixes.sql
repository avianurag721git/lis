-- Clinical & catalog correctness fixes (2026-12)
-- Idempotent migration: safe to run multiple times on existing volumes.

-- H5 & M6: Snapshot catalog metadata into lab_result_entries so verified reports are immutable,
-- and preserve critical direction (LOW / HIGH).
ALTER TABLE lab_result_entries ADD COLUMN IF NOT EXISTS snapshot_parameter_name TEXT NULL;
ALTER TABLE lab_result_entries ADD COLUMN IF NOT EXISTS snapshot_unit TEXT NULL;
ALTER TABLE lab_result_entries ADD COLUMN IF NOT EXISTS snapshot_methodology TEXT NULL;
ALTER TABLE lab_result_entries ADD COLUMN IF NOT EXISTS snapshot_formula_alias TEXT NULL;
ALTER TABLE lab_result_entries ADD COLUMN IF NOT EXISTS snapshot_critical_low NUMERIC NULL;
ALTER TABLE lab_result_entries ADD COLUMN IF NOT EXISTS snapshot_critical_high NUMERIC NULL;
ALTER TABLE lab_result_entries ADD COLUMN IF NOT EXISTS snapshot_reference_range TEXT NULL;
ALTER TABLE lab_result_entries ADD COLUMN IF NOT EXISTS critical_direction TEXT NULL;

-- H8: Store age bounds in DAYS for half-open [age_min_days, age_max_days) matching
ALTER TABLE parameter_normal_ranges ADD COLUMN IF NOT EXISTS age_min_days INT NULL CHECK (age_min_days >= 0);
ALTER TABLE parameter_normal_ranges ADD COLUMN IF NOT EXISTS age_max_days INT NULL CHECK (age_max_days >= 0);

UPDATE parameter_normal_ranges
SET age_min_days = ROUND(age_min * 365.25)::INT
WHERE age_min_days IS NULL AND age_min IS NOT NULL;

UPDATE parameter_normal_ranges
SET age_max_days = ROUND(age_max * 365.25)::INT
WHERE age_max_days IS NULL AND age_max IS NOT NULL;

-- M1: Enforce uniqueness even when age bounds are NULL using COALESCE
CREATE UNIQUE INDEX IF NOT EXISTS uq_param_ranges_coalesced
  ON parameter_normal_ranges (tenant_id, parameter_id, gender, COALESCE(age_min_days, -1), COALESCE(age_max_days, -1));

-- H10: Link individual samples/tubes to specific tests
CREATE TABLE IF NOT EXISTS sample_tests (
  id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  sample_id UUID NOT NULL REFERENCES samples(id) ON DELETE CASCADE,
  test_id UUID NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  order_item_id UUID NULL REFERENCES order_items(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, sample_id, test_id)
);

CREATE INDEX IF NOT EXISTS idx_sample_tests_sample ON sample_tests (tenant_id, sample_id);
CREATE INDEX IF NOT EXISTS idx_sample_tests_test ON sample_tests (tenant_id, test_id);

-- L4: Unique test code per tenant when code is provided
CREATE UNIQUE INDEX IF NOT EXISTS uq_tests_tenant_code
  ON tests (tenant_id, code)
  WHERE code IS NOT NULL;

-- H11: Composite unique indexes on (tenant_id, id) for tenant-scoped integrity
CREATE UNIQUE INDEX IF NOT EXISTS uq_departments_tenant_id ON departments (tenant_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_tests_tenant_id ON tests (tenant_id, id);

-- H3: One-time alias backfill (moved out of GET listPending; fixed LIKE for Direct vs Indirect Bilirubin)
UPDATE parameters
SET formula_alias = 'Total_Bilirubin'
WHERE (formula_alias IS NULL OR TRIM(formula_alias) = '')
  AND LOWER(name) IN ('bilirubin total', 'total bilirubin');

UPDATE parameters
SET formula_alias = 'Direct_Bilirubin'
WHERE (formula_alias IS NULL OR TRIM(formula_alias) = '')
  AND LOWER(name) LIKE '%direct%bilirubin%'
  AND LOWER(name) NOT LIKE '%indirect%';

UPDATE parameters
SET formula_alias = 'Indirect_Bilirubin'
WHERE (formula_alias IS NULL OR TRIM(formula_alias) = '')
  AND LOWER(name) LIKE '%indirect%bilirubin%';

UPDATE parameters
SET formula_alias = 'Albumin'
WHERE (formula_alias IS NULL OR TRIM(formula_alias) = '')
  AND LOWER(name) = 'albumin';

UPDATE parameters
SET formula_alias = 'Total_Protein'
WHERE (formula_alias IS NULL OR TRIM(formula_alias) = '')
  AND LOWER(name) LIKE '%total%protein%';

UPDATE parameters
SET formula_alias = 'Globulin'
WHERE (formula_alias IS NULL OR TRIM(formula_alias) = '')
  AND LOWER(name) = 'globulin';

UPDATE parameters
SET formula_alias = 'Total_Cholesterol'
WHERE (formula_alias IS NULL OR TRIM(formula_alias) = '')
  AND LOWER(name) LIKE '%total%cholesterol%';

UPDATE parameters
SET formula_alias = 'HDL'
WHERE (formula_alias IS NULL OR TRIM(formula_alias) = '')
  AND LOWER(name) IN ('hdl', 'hdl cholesterol');

UPDATE parameters
SET formula_alias = 'Triglycerides'
WHERE (formula_alias IS NULL OR TRIM(formula_alias) = '')
  AND LOWER(name) LIKE 'triglyceride%';

UPDATE parameters
SET formula_alias = 'LDL'
WHERE (formula_alias IS NULL OR TRIM(formula_alias) = '')
  AND LOWER(name) IN ('ldl', 'ldl cholesterol');

-- A Cockcroft-Gault formula that hard-codes age and weight (for example "(140 - 40) * 70")
-- reports the same eGFR for every patient. Replace only that unsafe pattern with CKD-EPI 2021,
-- which uses the patient's age, sex, and creatinine.
UPDATE parameters
SET formula = 'if(AGE < 18 || (SEX != ''M'' && SEX != ''F'') || Creatinine <= 0, null, 142 * pow(min(Creatinine / if(SEX == ''F'', 0.7, 0.9), 1), if(SEX == ''F'', -0.241, -0.302)) * pow(max(Creatinine / if(SEX == ''F'', 0.7, 0.9), 1), -1.200) * pow(0.9938, AGE) * if(SEX == ''F'', 1.012, 1))',
    formula_alias = COALESCE(NULLIF(TRIM(formula_alias), ''), 'eGFR'),
    input_type = 'FORMULA',
    updated_at = NOW()
WHERE LOWER(name) = 'egfr'
  AND formula ~ '\(140 - [0-9]+\)';
