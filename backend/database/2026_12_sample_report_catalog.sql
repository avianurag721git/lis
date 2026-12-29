-- Sample-report catalog fields: printed test interpretation and multi-line reference text.
ALTER TABLE tests ADD COLUMN IF NOT EXISTS interpretation TEXT;
ALTER TABLE parameters ADD COLUMN IF NOT EXISTS reference_text TEXT;
