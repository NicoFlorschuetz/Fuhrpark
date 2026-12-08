ALTER TABLE vehicles ADD COLUMN odometer INTEGER;
--> statement-breakpoint
ALTER TABLE vehicles ADD COLUMN initial_odometer INTEGER;
--> statement-breakpoint
CREATE TABLE trailers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  inspection_date TEXT,
  workshop INTEGER NOT NULL DEFAULT 0,
  tow_ids TEXT NOT NULL DEFAULT '[]'
);
--> statement-breakpoint
CREATE VIEW fleet_assets AS
  SELECT id,name,type,inspection_date,workshop,odometer,initial_odometer,'[]' AS tow_ids FROM vehicles
  UNION ALL
  SELECT id,name,'Anhänger',inspection_date,workshop,NULL,NULL,tow_ids FROM trailers;
