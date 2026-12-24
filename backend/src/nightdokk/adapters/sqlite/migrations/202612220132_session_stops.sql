ALTER TABLE sessions ADD COLUMN stop_kind TEXT CHECK (stop_kind IN ('sign_in', 'time_limit', 'cost_limit', 'stalled'));
ALTER TABLE sessions ADD COLUMN stop_acknowledged INTEGER NOT NULL DEFAULT 0 CHECK (stop_acknowledged IN (0, 1));
ALTER TABLE sessions ADD COLUMN stop_count INTEGER NOT NULL DEFAULT 0 CHECK (stop_count >= 0);
ALTER TABLE sessions ADD COLUMN last_activity_at TEXT;
ALTER TABLE sessions ADD COLUMN open_tool_calls INTEGER NOT NULL DEFAULT 0 CHECK (open_tool_calls >= 0);
