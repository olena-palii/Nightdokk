CREATE TABLE run_commits (
    run_id TEXT NOT NULL REFERENCES orchestrator_runs(id),
    commit_sha TEXT NOT NULL CHECK (length(commit_sha) = 40 AND commit_sha NOT GLOB '*[^0-9a-f]*'),
    handed_over INTEGER NOT NULL DEFAULT 0 CHECK (handed_over IN (0, 1)),
    checks_passed INTEGER CHECK (checks_passed IN (0, 1)),
    reviewed INTEGER NOT NULL DEFAULT 0 CHECK (reviewed IN (0, 1)),
    PRIMARY KEY (run_id, commit_sha)
);

CREATE TABLE run_heads (
    run_id TEXT PRIMARY KEY REFERENCES orchestrator_runs(id),
    commit_sha TEXT NOT NULL,
    FOREIGN KEY (run_id, commit_sha) REFERENCES run_commits (run_id, commit_sha)
);
