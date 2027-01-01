ALTER TABLE settings ADD COLUMN backup_choice_open INTEGER NOT NULL DEFAULT 0
    CHECK (backup_choice_open IN (0, 1));
ALTER TABLE settings ADD COLUMN backup_failure TEXT;
UPDATE settings SET auto_backup = 1 WHERE NOT EXISTS (SELECT 1 FROM projects);
UPDATE settings SET backup_choice_open = 1 WHERE auto_backup = 0;
