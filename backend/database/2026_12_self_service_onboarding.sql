-- Self-service tenant onboarding remediation (fresh-tenant UAT UAT-FT-20261223-mxzuy8fi).
-- Idempotent: safe on every boot. Existing rows are never rewritten except where noted.

-- Invoices snapshot the tenant's own GSTIN at creation; never a placeholder.
-- Existing invoices keep whatever value they were issued with (historical financial records).
ALTER TABLE cashier_invoices ALTER COLUMN lab_gstin SET DEFAULT '';

-- Staff lifecycle: deactivation blocks login and refresh and revokes sessions.
ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ NULL;
ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS deactivated_by_user_id TEXT NULL;
ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;

-- First-time onboarding: completion is recorded explicitly; step status is computed from real data.
CREATE TABLE IF NOT EXISTS tenant_onboarding (
  tenant_id TEXT PRIMARY KEY,
  -- Steps with no objective data check (billing review, notifications) are acknowledged by the lab manager.
  acknowledged_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  completed_at TIMESTAMPTZ NULL,
  completed_by_user_id TEXT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One-time: labs already operating before this release (any booked order) are treated as onboarded,
-- so existing tenants are not sent back through first-time setup. Runs once, guarded by a marker.
CREATE TABLE IF NOT EXISTS schema_one_time_markers (
  name TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_one_time_markers WHERE name = 'tenant_onboarding_backfill_2026_12') THEN
    INSERT INTO tenant_onboarding (tenant_id, completed_at, completed_by_user_id)
    SELECT DISTINCT tenant_id, NOW(), 'system:pre-onboarding-release' FROM order_bookings
    ON CONFLICT (tenant_id) DO NOTHING;
    INSERT INTO schema_one_time_markers (name) VALUES ('tenant_onboarding_backfill_2026_12');
  END IF;
END $$;

-- Catalog: tests can be retired without deleting history.
ALTER TABLE tests ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE tests ADD COLUMN IF NOT EXISTS turnaround_hours INT NULL CHECK (turnaround_hours IS NULL OR turnaround_hours >= 0);

-- Price history: every test/package price change is appended, never updated.
CREATE TABLE IF NOT EXISTS catalog_price_history (
  id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('TEST', 'PACKAGE')),
  item_id UUID NOT NULL,
  old_price_minor BIGINT NULL,
  new_price_minor BIGINT NOT NULL CHECK (new_price_minor >= 0),
  reason TEXT NULL,
  changed_by_user_id TEXT NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_catalog_price_history_item
  ON catalog_price_history (tenant_id, item_type, item_id, changed_at DESC);

-- Report template builder: named templates with immutable versions.
CREATE TABLE IF NOT EXISTS report_layout_templates (
  id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'INACTIVE', 'ARCHIVED')),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  department_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  current_version INT NOT NULL DEFAULT 1,
  created_by_user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, name)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_report_layout_templates_default
  ON report_layout_templates (tenant_id) WHERE is_default AND status = 'ACTIVE';

CREATE TABLE IF NOT EXISTS report_layout_template_versions (
  id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  template_id UUID NOT NULL REFERENCES report_layout_templates(id) ON DELETE RESTRICT,
  version INT NOT NULL,
  report_mode TEXT NOT NULL CHECK (report_mode IN ('STANDARD', 'DETAILED')),
  layout JSONB NOT NULL,
  change_note TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, template_id, version)
);

-- A published template version is a historical record: issued reports point at it.
CREATE OR REPLACE FUNCTION report_layout_template_versions_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'report_layout_template_versions rows are immutable; publish a new version instead';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_report_layout_template_versions_immutable ON report_layout_template_versions;
CREATE TRIGGER trg_report_layout_template_versions_immutable
  BEFORE UPDATE OR DELETE ON report_layout_template_versions
  FOR EACH ROW EXECUTE FUNCTION report_layout_template_versions_immutable();

-- report_verifications.template_version_id / file_path are added in reportSecurity.schema.ts,
-- which owns that lazily-created table.

-- Cashier refund lifecycle: PENDING -> COMPLETED | REJECTED. Rows are never deleted.
ALTER TABLE cashier_refunds ADD COLUMN IF NOT EXISTS method TEXT NULL;
ALTER TABLE cashier_refunds ADD COLUMN IF NOT EXISTS disbursement_reference TEXT NULL;
ALTER TABLE cashier_refunds ADD COLUMN IF NOT EXISTS completed_by_user_id TEXT NULL;
ALTER TABLE cashier_refunds ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ NULL;
ALTER TABLE cashier_refunds ADD COLUMN IF NOT EXISTS rejected_by_user_id TEXT NULL;
ALTER TABLE cashier_refunds ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ NULL;
ALTER TABLE cashier_refunds ADD COLUMN IF NOT EXISTS rejection_reason TEXT NULL;
ALTER TABLE cashier_refunds ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE cashier_refunds DROP CONSTRAINT IF EXISTS cashier_refunds_status_check;
ALTER TABLE cashier_refunds ADD CONSTRAINT cashier_refunds_status_check
  CHECK (status IN ('PENDING', 'COMPLETED', 'REJECTED'));
CREATE INDEX IF NOT EXISTS idx_cashier_refunds_status ON cashier_refunds (tenant_id, status, created_at DESC);

-- Booking retries (timeouts, double clicks) carry the same Idempotency-Key and must not create a second order.
ALTER TABLE order_bookings ADD COLUMN IF NOT EXISTS idempotency_key TEXT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_order_bookings_idempotency
  ON order_bookings (tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
