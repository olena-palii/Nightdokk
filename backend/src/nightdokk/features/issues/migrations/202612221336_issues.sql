CREATE TABLE issues (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES orchestrator_runs(id),
    source TEXT NOT NULL CHECK (source IN ('user', 'review', 'check', 'coordinator')),
    found_by TEXT,
    title TEXT NOT NULL,
    details TEXT NOT NULL,
    priority TEXT NOT NULL CHECK (priority IN ('P0', 'P1', 'P2', 'P3', 'P4')),
    decision TEXT CHECK (decision IN (
        'fix_now', 'out_of_plan', 'not_a_problem', 'duplicate', 'deferred', 'needs_you'
    )),
    decision_reason TEXT,
    useful INTEGER CHECK (useful IN (0, 1)),
    process_cause TEXT,
    created_at TEXT NOT NULL,
    CHECK ((decision IS NULL) = (decision_reason IS NULL)),
    CHECK (useful IS NULL OR decision IS NOT NULL)
);

CREATE INDEX issues_by_run ON issues (run_id, created_at);

CREATE TABLE issue_tags (
    issue_id TEXT NOT NULL REFERENCES issues(id),
    tag TEXT NOT NULL,
    PRIMARY KEY (issue_id, tag)
);
