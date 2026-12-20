-- Drivers who may approve new bookings from their route link, not just do the stops.
ALTER TABLE drivers ADD COLUMN can_approve INTEGER NOT NULL DEFAULT 0;
