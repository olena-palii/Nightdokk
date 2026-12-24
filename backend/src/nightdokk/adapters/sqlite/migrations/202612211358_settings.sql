CREATE TABLE settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    auto_backup INTEGER NOT NULL CHECK (auto_backup IN (0, 1))
);
INSERT INTO settings (id, auto_backup) VALUES (1, 0);
