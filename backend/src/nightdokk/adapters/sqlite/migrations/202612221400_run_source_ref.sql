ALTER TABLE orchestrator_runs ADD COLUMN source_ref TEXT;

UPDATE orchestrator_runs
SET state = 'failed',
    failure_json = json_object(
        'kind', 'launch_failed',
        'step_id', coalesce(current_step_id, 'unknown'),
        'error', 'The run was never started: Nightdokk stopped before it could launch the first step.'
    )
WHERE state = 'queued'
  AND id NOT IN (SELECT orchestrator_run_id FROM sessions WHERE orchestrator_run_id IS NOT NULL);
