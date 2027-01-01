CREATE TABLE run_pull_requests (
    run_id TEXT PRIMARY KEY REFERENCES orchestrator_runs(id),
    wanted_commit TEXT NOT NULL CHECK (length(wanted_commit) = 40 AND wanted_commit NOT GLOB '*[^0-9a-f]*'),
    published_commit TEXT,
    number INTEGER,
    url TEXT,
    state TEXT CHECK (state IN ('open', 'closed', 'merged', 'none')),
    problem TEXT,
    problem_message TEXT,
    CHECK ((number IS NULL) = (url IS NULL)),
    CHECK ((problem IS NULL) = (problem_message IS NULL))
);
