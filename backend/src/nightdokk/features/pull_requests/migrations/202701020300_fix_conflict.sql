ALTER TABLE run_pull_requests ADD COLUMN conflict_fix TEXT CHECK (conflict_fix IN ('wanted', 'ready'));
