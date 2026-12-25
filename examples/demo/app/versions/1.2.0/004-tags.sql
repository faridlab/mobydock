-- Broken on purpose. The first two statements are done when the third one fails, so the database
-- is left half changed and the notes are gone.
ALTER TABLE notes ADD COLUMN tags text;
DELETE FROM notes;
SELECT this_function_does_not_exist();
