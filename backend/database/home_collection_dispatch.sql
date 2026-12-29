-- Home-collection dispatch: assign a collector and keep the visit on that person's list.

ALTER TABLE order_bookings ADD COLUMN IF NOT EXISTS assigned_phlebotomist_id TEXT NULL;
ALTER TABLE order_bookings ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS idx_order_bookings_assigned_phleb
  ON order_bookings (tenant_id, assigned_phlebotomist_id)
  WHERE collection_type = 'HOME_COLLECTION';
