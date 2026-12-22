-- One row per issued refresh token (keyed by JWT jti). Lets each device hold its own
-- session, supports per-session logout, and detects refresh-token reuse.
CREATE TABLE IF NOT EXISTS auth_refresh_sessions (
  jti TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_refresh_sessions_user
  ON auth_refresh_sessions (user_id) WHERE revoked_at IS NULL;
