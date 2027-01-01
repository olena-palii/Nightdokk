CREATE TABLE run_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL REFERENCES orchestrator_runs(id) ON DELETE CASCADE,
    comment_id TEXT NOT NULL,
    thread_id TEXT,
    url TEXT NOT NULL,
    place TEXT,
    text TEXT NOT NULL,
    settled INTEGER NOT NULL CHECK (settled IN (0, 1)),
    state TEXT NOT NULL CHECK (state IN ('open', 'told', 'sent', 'answered')),
    UNIQUE (run_id, comment_id)
);
