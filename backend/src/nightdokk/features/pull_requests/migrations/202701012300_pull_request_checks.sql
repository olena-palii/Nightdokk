ALTER TABLE run_pull_requests ADD COLUMN waiting_since TEXT;
ALTER TABLE run_pull_requests ADD COLUMN judgement_json TEXT;
ALTER TABLE run_pull_requests ADD COLUMN read_at TEXT;
