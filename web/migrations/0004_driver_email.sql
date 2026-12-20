-- Where a driver hears about new, moved and dropped stops. Blank means you text them.
ALTER TABLE drivers ADD COLUMN email TEXT NOT NULL DEFAULT '';
