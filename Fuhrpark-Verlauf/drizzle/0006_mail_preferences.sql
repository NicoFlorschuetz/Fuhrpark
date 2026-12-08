ALTER TABLE mail_queue ADD COLUMN event_data TEXT;
--> statement-breakpoint
UPDATE mail_queue SET kind='cancel' WHERE kind='decision'
 AND EXISTS (SELECT 1 FROM requests WHERE id=mail_queue.request_id AND json_extract(data,'$.status')='Storniert');
--> statement-breakpoint
CREATE TRIGGER mail_apply_preferences AFTER INSERT ON mail_queue
BEGIN
  UPDATE mail_queue SET kind='cancel' WHERE id=NEW.id AND kind='decision'
    AND EXISTS (SELECT 1 FROM requests WHERE id=NEW.request_id AND json_extract(data,'$.status')='Storniert');
  UPDATE mail_queue SET event_data=(SELECT json_object(
    'status',json_extract(data,'$.status'),'changeDecision',json_extract(data,'$.changeDecision'),
    'vehicle',json_extract(data,'$.vehicle'),'name',json_extract(data,'$.name'),'purpose',json_extract(data,'$.purpose'),
    'start',json_extract(data,'$.start'),'end',json_extract(data,'$.end'),'proposal',json_extract(data,'$.proposal'))
    FROM requests WHERE id=NEW.request_id) WHERE id=NEW.id AND kind IN ('revision','decision','cancel');
  DELETE FROM mail_queue WHERE id=NEW.id AND (
    coalesce((SELECT json_extract(value,'$.' || mail_queue.kind) FROM settings WHERE name='mailPreferences'),1)=0
    OR (destination!='admin' AND coalesce((SELECT json_extract(data,'$.notifyKinds.' || mail_queue.kind)
      FROM requests WHERE id=NEW.request_id),1)=0)
  );
END;
