ALTER TABLE settings ADD COLUMN backup_failure TEXT;
UPDATE settings SET auto_backup = 1
    WHERE NOT EXISTS (SELECT 1 FROM nodes);
