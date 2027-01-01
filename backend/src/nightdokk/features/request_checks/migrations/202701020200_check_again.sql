ALTER TABLE run_commits ADD COLUMN unchecked INTEGER NOT NULL DEFAULT 0 CHECK (unchecked IN (0, 1));
ALTER TABLE run_pull_requests ADD COLUMN recheck TEXT CHECK (recheck IN ('wanted', 'reopening'));
ALTER TABLE run_pull_requests ADD COLUMN rerun_commit TEXT;
