-- Use the existing decision queue key, including when a proposal is decided in the same edit.
CREATE TRIGGER mail_approved_vehicle_change AFTER UPDATE OF data ON requests
WHEN json_extract(OLD.data,'$.status')='Freigegeben'
  AND json_extract(NEW.data,'$.status')='Freigegeben'
  AND coalesce(json_extract(NEW.data,'$.notifyEmail'),'')!=''
  AND EXISTS(SELECT 1 FROM settings WHERE name='mailTokens')
  AND (
    CASE WHEN coalesce(json_extract(OLD.data,'$.vehicleId'),'')!='' AND coalesce(json_extract(NEW.data,'$.vehicleId'),'')!=''
      THEN json_extract(OLD.data,'$.vehicleId') IS NOT json_extract(NEW.data,'$.vehicleId')
      ELSE json_extract(OLD.data,'$.vehicle') IS NOT json_extract(NEW.data,'$.vehicle') END
    OR CASE WHEN coalesce(json_extract(OLD.data,'$.towVehicleId'),'')!='' AND coalesce(json_extract(NEW.data,'$.towVehicleId'),'')!=''
      THEN json_extract(OLD.data,'$.towVehicleId') IS NOT json_extract(NEW.data,'$.towVehicleId')
      ELSE coalesce(json_extract(OLD.data,'$.towVehicle'),'')!=coalesce(json_extract(NEW.data,'$.towVehicle'),'') END
  )
BEGIN
  INSERT OR IGNORE INTO mail_queue(id,kind,group_id,request_id,destination)
    VALUES ('decision:'||NEW.id||':'||NEW.version,'decision',json_extract(NEW.data,'$.requestGroup'),NEW.id,json_extract(NEW.data,'$.notifyEmail'));
  UPDATE mail_queue SET event_data=json_set(event_data,
    '$.previousAssignment',json_object('vehicle',json_extract(OLD.data,'$.vehicle'),'towVehicle',json_extract(OLD.data,'$.towVehicle')),
    '$.towVehicle',json_extract(NEW.data,'$.towVehicle'),'$.allDay',json_extract(NEW.data,'$.allDay'))
    WHERE id='decision:'||NEW.id||':'||NEW.version;
END;
