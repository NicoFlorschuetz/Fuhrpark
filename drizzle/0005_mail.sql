CREATE TABLE mail_queue (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, group_id TEXT, request_id TEXT NOT NULL,
  destination TEXT NOT NULL, created INTEGER NOT NULL DEFAULT (unixepoch()),
  ready INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT
);
--> statement-breakpoint
CREATE INDEX mail_due ON mail_queue(ready,created);
--> statement-breakpoint
CREATE TRIGGER mail_new_request AFTER INSERT ON requests
WHEN EXISTS(SELECT 1 FROM settings WHERE name='mailTokens')
BEGIN
  INSERT OR IGNORE INTO mail_queue(id,kind,group_id,request_id,destination)
    VALUES ('admin:'||json_extract(NEW.data,'$.requestGroup'),'new',json_extract(NEW.data,'$.requestGroup'),NEW.id,'admin');
  INSERT OR IGNORE INTO mail_queue(id,kind,group_id,request_id,destination)
    SELECT 'receipt:'||json_extract(NEW.data,'$.requestGroup'),'receipt',json_extract(NEW.data,'$.requestGroup'),NEW.id,json_extract(NEW.data,'$.notifyEmail')
    WHERE coalesce(json_extract(NEW.data,'$.notifyEmail'),'')!='';
END;
--> statement-breakpoint
CREATE TRIGGER mail_request_change AFTER UPDATE OF data ON requests
WHEN EXISTS(SELECT 1 FROM settings WHERE name='mailTokens')
BEGIN
  INSERT OR IGNORE INTO mail_queue(id,kind,group_id,request_id,destination)
    SELECT 'revision:'||NEW.id||':'||NEW.version,'revision',json_extract(NEW.data,'$.requestGroup'),NEW.id,'admin'
    WHERE json_extract(NEW.data,'$.proposal') IS NOT NULL AND json_extract(NEW.data,'$.proposal') IS NOT json_extract(OLD.data,'$.proposal');
  INSERT OR IGNORE INTO mail_queue(id,kind,group_id,request_id,destination)
    SELECT 'decision:'||NEW.id||':'||NEW.version,'decision',json_extract(NEW.data,'$.requestGroup'),NEW.id,json_extract(NEW.data,'$.notifyEmail')
    WHERE coalesce(json_extract(NEW.data,'$.notifyEmail'),'')!='' AND
      (json_extract(NEW.data,'$.status') IS NOT json_extract(OLD.data,'$.status') OR
      (json_extract(OLD.data,'$.proposal') IS NOT NULL AND json_extract(NEW.data,'$.proposal') IS NULL));
END;
