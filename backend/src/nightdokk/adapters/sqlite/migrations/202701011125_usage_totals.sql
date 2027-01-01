CREATE TABLE usage_totals (
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    conversation_id TEXT NOT NULL,
    total_of TEXT NOT NULL,
    input_tokens INTEGER NOT NULL,
    output_tokens INTEGER NOT NULL,
    cache_read_tokens INTEGER NOT NULL,
    cache_write_tokens INTEGER NOT NULL,
    PRIMARY KEY (session_id, conversation_id, total_of)
);

INSERT INTO usage_totals
SELECT t.session_id, COALESCE(s.provider_session_id, ''),
       CASE t.provider WHEN 'claude' THEN 'before update: ' || COALESCE(t.model, '') ELSE '' END,
       MAX(t.input_tokens), MAX(t.output_tokens),
       MAX(t.cache_read_tokens), MAX(t.cache_write_tokens)
FROM token_usage AS t
JOIN sessions AS s ON s.id = t.session_id
GROUP BY 1, 2, 3;
