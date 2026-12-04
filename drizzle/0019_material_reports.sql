CREATE TABLE material_reports (
  id TEXT PRIMARY KEY,
  vehicle_id TEXT NOT NULL,
  callsign TEXT NOT NULL,
  item TEXT NOT NULL,
  issue TEXT NOT NULL CHECK(issue IN ('Defekt','Fehlt','Sonstiges')),
  description TEXT NOT NULL,
  assessment TEXT NOT NULL,
  contact TEXT NOT NULL,
  photo_key TEXT,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'Neu',
  blocked INTEGER NOT NULL DEFAULT 0,
  public_title TEXT NOT NULL DEFAULT '',
  history TEXT NOT NULL DEFAULT '[]',
  version INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE INDEX material_reports_vehicle ON material_reports(vehicle_id,blocked,status);
