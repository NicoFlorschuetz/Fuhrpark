CREATE TABLE push_devices (
  id TEXT PRIMARY KEY, token TEXT NOT NULL, environment TEXT NOT NULL,
  session_key TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0, sound INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE push_jobs (
  id TEXT PRIMARY KEY, device_id TEXT NOT NULL, session_key TEXT NOT NULL,
  event_key TEXT NOT NULL, request_id TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()*1000),
  next_at INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0,
  done INTEGER NOT NULL DEFAULT 0, lease TEXT, last_error TEXT
);
--> statement-breakpoint
CREATE INDEX push_jobs_due ON push_jobs(done,next_at);
--> statement-breakpoint
CREATE TRIGGER request_push_insert AFTER INSERT ON requests
WHEN json_extract(NEW.data,'$.status')='Offen'
BEGIN
  INSERT OR IGNORE INTO push_jobs(id,device_id,session_key,event_key,request_id)
  SELECT coalesce(nullif(json_extract(NEW.data,'$.requestGroup'),''),NEW.id)||':'||d.id,
    d.id,d.session_key,coalesce(nullif(json_extract(NEW.data,'$.requestGroup'),''),NEW.id),NEW.id
  FROM push_devices d JOIN oauth_states s ON s.id=d.session_key
  WHERE d.enabled=1 AND s.expires>unixepoch()*1000;
END;
