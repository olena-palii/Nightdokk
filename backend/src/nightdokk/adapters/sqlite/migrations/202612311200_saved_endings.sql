CREATE TABLE new_session_actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('cancel', 'end', 'failure', 'pause')),
    state TEXT NOT NULL CHECK (state IN ('waiting', 'carried_out', 'replaced')),
    container_id TEXT,
    ending_json TEXT CHECK (ending_json IS NULL OR json_valid(ending_json)),
    created_at TEXT NOT NULL,
    ended_at TEXT,
    CHECK ((state = 'waiting') = (ended_at IS NULL)),
    CHECK ((kind = 'cancel') = (ending_json IS NULL)),
    CHECK ((kind = 'cancel') = (container_id IS NULL))
);
INSERT INTO new_session_actions (id, session_id, kind, state, created_at, ended_at)
    SELECT id, session_id, kind, state, created_at, ended_at FROM session_actions;
DROP TABLE session_actions;
ALTER TABLE new_session_actions RENAME TO session_actions;
CREATE UNIQUE INDEX one_waiting_action_per_session
    ON session_actions (session_id) WHERE state = 'waiting';
