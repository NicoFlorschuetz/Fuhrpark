-- Häufig abgefragte Felder der Anfragen als generierte Spalten. Sie werden aus data abgeleitet und
-- benötigen keine Datenmigration; Schreibzugriffe ändern weiterhin nur data.
ALTER TABLE requests ADD COLUMN req_start TEXT GENERATED ALWAYS AS (json_extract(data,'$.start')) VIRTUAL;
--> statement-breakpoint
ALTER TABLE requests ADD COLUMN req_end TEXT GENERATED ALWAYS AS (json_extract(data,'$.end')) VIRTUAL;
--> statement-breakpoint
ALTER TABLE requests ADD COLUMN req_status TEXT GENERATED ALWAYS AS (json_extract(data,'$.status')) VIRTUAL;
--> statement-breakpoint
ALTER TABLE requests ADD COLUMN request_group TEXT GENERATED ALWAYS AS (json_extract(data,'$.requestGroup')) VIRTUAL;
--> statement-breakpoint
ALTER TABLE requests ADD COLUMN vehicle_name TEXT GENERATED ALWAYS AS (json_extract(data,'$.vehicle')) VIRTUAL;
--> statement-breakpoint
ALTER TABLE requests ADD COLUMN vehicle_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.vehicleId')) VIRTUAL;
--> statement-breakpoint
ALTER TABLE requests ADD COLUMN tow_vehicle_name TEXT GENERATED ALWAYS AS (json_extract(data,'$.towVehicle')) VIRTUAL;
--> statement-breakpoint
ALTER TABLE requests ADD COLUMN tow_vehicle_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.towVehicleId')) VIRTUAL;
--> statement-breakpoint
ALTER TABLE requests ADD COLUMN sync_state TEXT GENERATED ALWAYS AS (json_extract(data,'$.syncState')) VIRTUAL;
--> statement-breakpoint
ALTER TABLE requests ADD COLUMN google_event_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.googleEventId')) VIRTUAL;
--> statement-breakpoint
ALTER TABLE requests ADD COLUMN lock_until INTEGER GENERATED ALWAYS AS (json_extract(data,'$.lockUntil')) VIRTUAL;
--> statement-breakpoint
ALTER TABLE requests ADD COLUMN reference TEXT GENERATED ALWAYS AS (json_extract(data,'$.reference')) VIRTUAL;
--> statement-breakpoint
ALTER TABLE requests ADD COLUMN purpose TEXT GENERATED ALWAYS AS (json_extract(data,'$.purpose')) VIRTUAL;
--> statement-breakpoint
ALTER TABLE requests ADD COLUMN requester_name TEXT GENERATED ALWAYS AS (json_extract(data,'$.name')) VIRTUAL;
--> statement-breakpoint
ALTER TABLE requests ADD COLUMN all_day INTEGER GENERATED ALWAYS AS (json_extract(data,'$.allDay')) VIRTUAL;
--> statement-breakpoint
CREATE INDEX requests_group ON requests(request_group);
--> statement-breakpoint
CREATE INDEX requests_status_period ON requests(req_status,req_start,req_end);
