CREATE INDEX events_by_session ON events (session_id);
CREATE INDEX token_usage_by_session ON token_usage (session_id);
CREATE INDEX artifacts_by_session ON artifacts (session_id);
CREATE INDEX sessions_by_run ON sessions (orchestrator_run_id);
