CREATE TABLE run_approvals (
    run_id TEXT PRIMARY KEY REFERENCES orchestrator_runs(id),
    commit_sha TEXT NOT NULL,
    approved_by TEXT NOT NULL CHECK (approved_by = 'owner'),
    approved_at TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('wanted', 'sending', 'refused', 'merged')),
    message TEXT,
    merged_commit TEXT
);
