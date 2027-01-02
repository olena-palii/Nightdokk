UPDATE sessions SET title = (
    SELECT r.name FROM orchestrator_runs AS r WHERE r.id = sessions.orchestrator_run_id
)
WHERE orchestrator_run_id IS NOT NULL;
