ALTER TABLE workshop_visits ADD COLUMN is_inspection INTEGER NOT NULL DEFAULT 0 CHECK(is_inspection IN (0,1));
--> statement-breakpoint
CREATE UNIQUE INDEX workshop_one_open_inspection ON workshop_visits(vehicle_id)
WHERE is_inspection=1 AND status IN ('Geplant','In der Werkstatt') AND delete_pending=0;
