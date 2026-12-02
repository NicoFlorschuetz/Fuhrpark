ALTER TABLE vehicles ADD COLUMN license_plate TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE trailers ADD COLUMN license_plate TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
DROP VIEW fleet_assets;
--> statement-breakpoint
CREATE VIEW fleet_assets AS
  SELECT id,name,type,inspection_date,workshop,odometer,initial_odometer,'[]' AS tow_ids,license_plate FROM vehicles
  UNION ALL
  SELECT id,name,'Anhänger',inspection_date,workshop,NULL,NULL,tow_ids,license_plate FROM trailers;
