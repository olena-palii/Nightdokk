ALTER TABLE settings ADD COLUMN backup_failure TEXT;
UPDATE settings SET auto_backup = 1
    WHERE EXISTS (SELECT 1 FROM sqlite_temp_master WHERE name = 'new_database');
