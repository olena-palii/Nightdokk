ALTER TABLE settings ADD COLUMN backup_choice_open INTEGER NOT NULL DEFAULT 0
    CHECK (backup_choice_open IN (0, 1));
ALTER TABLE settings ADD COLUMN backup_failure TEXT;
UPDATE settings SET auto_backup = 1
    WHERE EXISTS (SELECT 1 FROM sqlite_temp_master WHERE name = 'new_database');
UPDATE settings SET backup_choice_open = 1 WHERE auto_backup = 0;
