CREATE TABLE remote_access (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    address TEXT NOT NULL,
    port INTEGER NOT NULL
);

CREATE TABLE connected_devices (
    token_digest BLOB PRIMARY KEY CHECK (length(token_digest) = 32),
    id TEXT NOT NULL UNIQUE,
    access_id INTEGER NOT NULL DEFAULT 1 REFERENCES remote_access(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    connected_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
);
