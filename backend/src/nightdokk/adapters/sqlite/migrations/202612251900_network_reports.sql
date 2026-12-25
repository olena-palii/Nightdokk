CREATE TABLE network_reports (
    container_id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE
);
INSERT OR IGNORE INTO network_reports (container_id, session_id)
SELECT container_id, id FROM sessions WHERE container_id IS NOT NULL AND state != 'running';
