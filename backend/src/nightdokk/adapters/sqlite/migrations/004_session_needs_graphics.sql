ALTER TABLE sessions ADD COLUMN needs_graphics INTEGER NOT NULL DEFAULT 0
    CHECK (needs_graphics IN (0, 1));
