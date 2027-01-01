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
WITH saved AS (
    SELECT session_id,
           CASE provider WHEN 'claude' THEN 'before update: ' || COALESCE(model, '') ELSE '' END
               AS total_of,
           input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
           julianday(recorded_at) AS recorded
    FROM token_usage
    WHERE input_tokens + output_tokens + cache_read_tokens + cache_write_tokens > 0
      AND NOT EXISTS (
          SELECT 1 FROM events AS reply
          WHERE token_usage.provider = 'claude'
            AND reply.session_id = token_usage.session_id
            AND reply.kind = 'user_reply'
            AND json_extract(reply.payload_json, '$.text') IN ('/clear', '/reset', '/new')
            AND julianday(reply.created_at) >= julianday(token_usage.recorded_at)
      )
),
latest AS (
    SELECT session_id, MAX(recorded) AS recorded FROM saved GROUP BY 1
)
SELECT saved.session_id, COALESCE(s.provider_session_id, ''), saved.total_of,
       SUM(saved.input_tokens), SUM(saved.output_tokens),
       SUM(saved.cache_read_tokens), SUM(saved.cache_write_tokens)
FROM saved
JOIN latest USING (session_id)
JOIN sessions AS s ON s.id = saved.session_id
WHERE saved.recorded > latest.recorded - 1.0 / 86400
GROUP BY 1, 2, 3;
