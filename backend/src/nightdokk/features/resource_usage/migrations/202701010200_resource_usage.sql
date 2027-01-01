CREATE TABLE session_resource_usage (
    session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    cpu_peak REAL,
    memory_peak_bytes INTEGER NOT NULL
);
CREATE INDEX sessions_by_state ON sessions (state);
