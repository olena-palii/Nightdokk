CREATE TABLE token_usage_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    account_id TEXT NOT NULL DEFAULT 'default',
    model TEXT,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
    cache_write_tokens INTEGER NOT NULL DEFAULT 0,
    recorded_at TEXT NOT NULL
);

INSERT INTO token_usage_new (
    id, session_id, provider, account_id, model, input_tokens, output_tokens,
    cache_read_tokens, cache_write_tokens, recorded_at
)
SELECT id, session_id, provider, account_id, model, input_tokens, output_tokens,
       cache_read_tokens, cache_write_tokens, recorded_at
FROM token_usage;

UPDATE sqlite_sequence SET seq = MAX(seq, (
    SELECT seq FROM sqlite_sequence WHERE name = 'token_usage'
))
WHERE name = 'token_usage_new' AND EXISTS (
    SELECT 1 FROM sqlite_sequence WHERE name = 'token_usage'
);

INSERT INTO sqlite_sequence (name, seq)
SELECT 'token_usage_new', seq FROM sqlite_sequence
WHERE name = 'token_usage' AND NOT EXISTS (
    SELECT 1 FROM sqlite_sequence WHERE name = 'token_usage_new'
);

DROP TABLE token_usage;
ALTER TABLE token_usage_new RENAME TO token_usage;
