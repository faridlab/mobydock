-- Version 1.0.0 still works on this table, so going back may keep the database.
ALTER TABLE notes ADD COLUMN author text NOT NULL DEFAULT 'nobody';
