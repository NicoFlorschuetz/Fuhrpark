ALTER TABLE vehicle_defects ADD COLUMN workshop_required INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE TABLE workshop_visits (
  id TEXT PRIMARY KEY,
  vehicle_id TEXT NOT NULL,
  callsign TEXT NOT NULL,
  shop TEXT NOT NULL,
  kind TEXT NOT NULL,
  start TEXT NOT NULL,
  finish TEXT,
  status TEXT NOT NULL CHECK (status IN ('Geplant','In der Werkstatt','Zurück','Abgesagt')),
  dropped TEXT,
  returned TEXT,
  defects TEXT NOT NULL DEFAULT '[]',
  mutation TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  synced INTEGER NOT NULL DEFAULT 0,
  sync_until INTEGER NOT NULL DEFAULT 0,
  sync_error TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE INDEX workshop_vehicle_dates ON workshop_visits(vehicle_id,status,start);
--> statement-breakpoint
CREATE UNIQUE INDEX workshop_one_dropoff ON workshop_visits(vehicle_id) WHERE status='In der Werkstatt';
