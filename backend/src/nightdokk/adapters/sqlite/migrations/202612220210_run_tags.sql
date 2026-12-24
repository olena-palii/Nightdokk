CREATE TABLE run_tags (
    run_id TEXT NOT NULL,
    tag TEXT NOT NULL,
    PRIMARY KEY (run_id, tag)
);

INSERT OR IGNORE INTO run_tags (run_id, tag)
SELECT COALESCE(s.orchestrator_run_id, s.id), st.tag
FROM session_tags AS st
JOIN sessions AS s ON s.id = st.session_id;

DROP TABLE session_tags;
