CREATE TABLE session_actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('cancel')),
    state TEXT NOT NULL CHECK (state IN ('waiting', 'carried_out')),
    created_at TEXT NOT NULL,
    ended_at TEXT,
    CHECK ((state = 'waiting') = (ended_at IS NULL))
);
CREATE UNIQUE INDEX one_waiting_action_per_session
    ON session_actions (session_id) WHERE state = 'waiting';
