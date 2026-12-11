-- Änderungsprotokoll und Push für neue Materialmeldungen.
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL DEFAULT (unixepoch()*1000),
  actor TEXT NOT NULL DEFAULT '',
  actor_name TEXT NOT NULL DEFAULT '',
  area TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE INDEX audit_log_at ON audit_log(at);
--> statement-breakpoint
ALTER TABLE push_devices ADD COLUMN material_reports_enabled INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE TRIGGER material_report_push_insert AFTER INSERT ON material_reports
BEGIN
  INSERT OR IGNORE INTO push_jobs(id,device_id,session_key,event_key,request_id,kind,vehicle_id)
  SELECT 'materialReport:'||NEW.id||':'||d.id,d.id,d.session_key,'materialReport:'||NEW.id,NEW.id,'materialReport',NEW.vehicle_id
  FROM push_devices d JOIN oauth_states s ON s.id=d.session_key
  WHERE d.material_reports_enabled=1 AND s.expires>unixepoch()*1000;
END;
