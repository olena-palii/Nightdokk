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
