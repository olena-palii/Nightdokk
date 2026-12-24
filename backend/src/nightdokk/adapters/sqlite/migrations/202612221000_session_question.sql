ALTER TABLE sessions ADD COLUMN question_id INTEGER;
UPDATE sessions SET question_id = (
    SELECT MAX(id) FROM events WHERE events.session_id = sessions.id AND kind = 'input_requested'
) WHERE state = 'waiting_input';
