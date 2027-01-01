CREATE TABLE inbox_items (
    id TEXT PRIMARY KEY,
    text TEXT NOT NULL CHECK (text <> ''),
    created_at TEXT NOT NULL,
    dismissed_at TEXT
);

CREATE INDEX inbox_items_shown ON inbox_items (created_at) WHERE dismissed_at IS NULL;
