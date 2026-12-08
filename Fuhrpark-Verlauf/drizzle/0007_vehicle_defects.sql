CREATE TABLE vehicle_defects (
  id TEXT PRIMARY KEY,
  vehicle_id TEXT NOT NULL,
  callsign TEXT NOT NULL,
  description TEXT NOT NULL,
  assessment TEXT NOT NULL,
  contact TEXT NOT NULL,
  photo_key TEXT,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'Neu',
  blocked INTEGER NOT NULL DEFAULT 0,
  history TEXT NOT NULL DEFAULT '[]',
  version INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE INDEX defects_by_vehicle ON vehicle_defects(vehicle_id,blocked);
