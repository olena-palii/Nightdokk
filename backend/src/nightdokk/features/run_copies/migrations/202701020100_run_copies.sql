CREATE TABLE run_copies (
    run_id TEXT PRIMARY KEY REFERENCES orchestrator_runs(id) ON DELETE CASCADE,
    fetched_at TEXT NOT NULL
);
