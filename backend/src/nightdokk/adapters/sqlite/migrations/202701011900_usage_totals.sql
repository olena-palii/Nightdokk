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
    SELECT id, session_id,
           CASE provider WHEN 'claude' THEN 'before update: ' || COALESCE(model, '') ELSE '' END
               AS total_of,
           input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
           julianday(recorded_at) AS recorded
    FROM token_usage
    WHERE input_tokens + output_tokens + cache_read_tokens + cache_write_tokens > 0
),
latest AS (
    SELECT session_id, MAX(id) AS id, MAX(recorded) AS recorded FROM saved GROUP BY 1
),
report AS (
    SELECT latest.session_id, latest.id, latest.recorded,
           (
               SELECT MAX(julianday(started.created_at)) FROM events AS started
               WHERE started.session_id = latest.session_id
                 AND started.kind = 'state_changed'
                 AND json_extract(started.payload_json, '$.state') = 'running'
                 AND julianday(started.created_at) <= latest.recorded
           ) AS started
    FROM latest
)
SELECT saved.session_id, COALESCE(s.provider_session_id, ''), saved.total_of,
       SUM(saved.input_tokens), SUM(saved.output_tokens),
       SUM(saved.cache_read_tokens), SUM(saved.cache_write_tokens)
FROM saved
JOIN report USING (session_id)
JOIN sessions AS s ON s.id = saved.session_id
WHERE CASE saved.total_of
          WHEN '' THEN saved.id = report.id
          ELSE saved.recorded >= COALESCE(report.started, report.recorded - 1.0 / 86400)
              AND (report.started IS NOT NULL OR saved.id = (
                  SELECT MAX(same.id) FROM saved AS same
                  WHERE same.session_id = saved.session_id AND same.total_of = saved.total_of
              ))
      END
GROUP BY 1, 2, 3;
