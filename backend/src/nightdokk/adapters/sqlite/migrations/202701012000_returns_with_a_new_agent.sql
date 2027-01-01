ALTER TABLE run_returns ADD COLUMN new_agent INTEGER NOT NULL DEFAULT 1
    CHECK (new_agent IN (0, 1));
