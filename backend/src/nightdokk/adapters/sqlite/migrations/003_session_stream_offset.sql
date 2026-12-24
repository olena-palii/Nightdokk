ALTER TABLE sessions ADD COLUMN stream_line_offset INTEGER NOT NULL DEFAULT 0
    CHECK (stream_line_offset >= 0);
