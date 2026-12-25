-- A mistake that is easy to make: this works, but the application still asks for `body`, so it never becomes healthy.
ALTER TABLE notes RENAME COLUMN body TO words;
