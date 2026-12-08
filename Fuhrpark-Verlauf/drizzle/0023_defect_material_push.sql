ALTER TABLE push_devices ADD COLUMN defects_enabled INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE push_devices ADD COLUMN material_blocks_enabled INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE push_jobs ADD COLUMN kind TEXT NOT NULL DEFAULT 'request';
--> statement-breakpoint
ALTER TABLE push_jobs ADD COLUMN vehicle_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TRIGGER defect_push_insert AFTER INSERT ON vehicle_defects
BEGIN
  INSERT OR IGNORE INTO push_jobs(id,device_id,session_key,event_key,request_id,kind,vehicle_id)
  SELECT 'defect:'||NEW.id||':'||d.id,d.id,d.session_key,'defect:'||NEW.id,NEW.id,'defect',NEW.vehicle_id
  FROM push_devices d JOIN oauth_states s ON s.id=d.session_key
  WHERE d.defects_enabled=1 AND s.expires>unixepoch()*1000;
END;
--> statement-breakpoint
-- A second blocked report on an already blocked vehicle does not create another alert.
-- The version distinguishes a later re-block after the vehicle has been released.
CREATE TRIGGER material_block_push_update AFTER UPDATE ON material_reports
WHEN NEW.blocked=1 AND NEW.status<>'Behoben'
  AND (OLD.blocked=0 OR OLD.status='Behoben')
  AND NOT EXISTS (SELECT 1 FROM material_reports m WHERE m.vehicle_id=NEW.vehicle_id
    AND m.id<>NEW.id AND m.blocked=1 AND m.status<>'Behoben')
BEGIN
  INSERT OR IGNORE INTO push_jobs(id,device_id,session_key,event_key,request_id,kind,vehicle_id)
  SELECT 'materialBlock:'||NEW.id||':'||NEW.version||':'||d.id,d.id,d.session_key,
    'materialBlock:'||NEW.id||':'||NEW.version,NEW.id,'materialBlock',NEW.vehicle_id
  FROM push_devices d JOIN oauth_states s ON s.id=d.session_key
  WHERE d.material_blocks_enabled=1 AND s.expires>unixepoch()*1000;
END;
