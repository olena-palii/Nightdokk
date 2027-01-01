CREATE TABLE run_returns (
    run_id TEXT NOT NULL REFERENCES orchestrator_runs(id),
    number INTEGER NOT NULL CHECK (number >= 1),
    source TEXT NOT NULL CHECK (source <> ''),
    commit_sha TEXT,
    report TEXT,
    session_id TEXT NOT NULL REFERENCES sessions(id),
    created_at TEXT NOT NULL,
    PRIMARY KEY (run_id, number)
);

WITH attempts AS (
    SELECT rowid AS position, id, orchestrator_run_id AS run_id, created_at,
           orchestrator_step_id AS step_id,
           lag(orchestrator_step_id) OVER run AS previous_step,
           lag(state) OVER run AS previous_state,
           lag(branch_fetch_json) OVER run AS previous_fetch
    FROM sessions
    WHERE orchestrator_run_id IS NOT NULL
    WINDOW run AS (PARTITION BY orchestrator_run_id ORDER BY rowid)
)
INSERT INTO run_returns (run_id, number, source, commit_sha, report, session_id, created_at)
SELECT run_id,
       row_number() OVER (PARTITION BY run_id ORDER BY position),
       CASE json_extract(previous_fetch, '$.kind')
           WHEN 'forbidden_mention' THEN 'forbidden_mention' ELSE 'checks' END,
       CASE WHEN json_extract(previous_fetch, '$.kind') IS NOT 'forbidden_mention' THEN (
           SELECT json_extract(earlier.branch_fetch_json, '$.head')
           FROM sessions AS earlier
           WHERE earlier.orchestrator_run_id = attempts.run_id
             AND earlier.rowid < attempts.position
             AND json_extract(earlier.branch_fetch_json, '$.head') IS NOT NULL
           ORDER BY earlier.rowid DESC
           LIMIT 1
       ) END,
       json_extract(previous_fetch, '$.report'),
       id,
       created_at
FROM attempts
WHERE previous_state = 'completed' AND previous_step = step_id;
