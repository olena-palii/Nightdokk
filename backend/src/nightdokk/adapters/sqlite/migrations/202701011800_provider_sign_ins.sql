CREATE TABLE provider_sign_ins (
    provider TEXT PRIMARY KEY,
    counter INTEGER NOT NULL DEFAULT 0 CHECK (counter >= 0),
    shown_by INTEGER NOT NULL DEFAULT 0 CHECK (shown_by BETWEEN 0 AND counter),
    works INTEGER CHECK (works IN (0, 1)),
    signed_in_at INTEGER NOT NULL DEFAULT 0 CHECK (signed_in_at BETWEEN 0 AND counter),
    seen_mark TEXT
) WITHOUT ROWID;

CREATE TABLE agent_starts (
    session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    number INTEGER NOT NULL CHECK (number > 0)
) WITHOUT ROWID;

INSERT INTO agent_starts (session_id, number)
SELECT id, ROW_NUMBER() OVER (
    PARTITION BY provider ORDER BY COALESCE((
        SELECT MAX(events.id) FROM events
        WHERE events.session_id = sessions.id AND events.kind = 'state_changed'
          AND json_extract(events.payload_json, '$.state') = 'running'
    ), 0), created_at, id
)
FROM sessions WHERE state IN ('provisioning', 'running');

INSERT INTO provider_sign_ins (provider, counter)
SELECT sessions.provider, MAX(agent_starts.number)
FROM agent_starts JOIN sessions ON sessions.id = agent_starts.session_id
GROUP BY sessions.provider;
