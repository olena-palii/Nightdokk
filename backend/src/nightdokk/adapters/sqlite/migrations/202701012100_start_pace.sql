ALTER TABLE provider_sign_ins ADD COLUMN fewer INTEGER NOT NULL DEFAULT 0 CHECK (fewer >= 0);
ALTER TABLE provider_sign_ins ADD COLUMN lowered_at INTEGER NOT NULL DEFAULT 0 CHECK (lowered_at >= 0);
ALTER TABLE provider_sign_ins ADD COLUMN worked INTEGER NOT NULL DEFAULT 0 CHECK (worked >= 0);
ALTER TABLE provider_sign_ins ADD COLUMN overloaded_at TEXT;
ALTER TABLE agent_starts ADD COLUMN has_worked INTEGER NOT NULL DEFAULT 0 CHECK (has_worked IN (0, 1));

UPDATE agent_starts SET has_worked = 1
WHERE session_id IN (SELECT id FROM sessions WHERE state = 'running' AND open_tool_calls > 0);
