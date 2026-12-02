ALTER TABLE workshop_visits ADD COLUMN note TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE vehicles ADD COLUMN inspection_set_at INTEGER;
--> statement-breakpoint
UPDATE vehicles SET inspection_set_at=unixepoch() WHERE inspection_date IS NOT NULL;
--> statement-breakpoint
CREATE TRIGGER vehicles_inspection_created AFTER INSERT ON vehicles
WHEN NEW.inspection_date IS NOT NULL
BEGIN
  UPDATE vehicles SET inspection_set_at=unixepoch() WHERE id=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER vehicles_inspection_changed AFTER UPDATE OF inspection_date ON vehicles
WHEN NEW.inspection_date IS NOT OLD.inspection_date
BEGIN
  UPDATE vehicles SET inspection_set_at=CASE WHEN NEW.inspection_date IS NULL THEN NULL ELSE unixepoch() END WHERE id=NEW.id;
END;
--> statement-breakpoint
ALTER TABLE trailers ADD COLUMN inspection_set_at INTEGER;
--> statement-breakpoint
UPDATE trailers SET inspection_set_at=unixepoch() WHERE inspection_date IS NOT NULL;
--> statement-breakpoint
CREATE TRIGGER trailers_inspection_created AFTER INSERT ON trailers
WHEN NEW.inspection_date IS NOT NULL
BEGIN
  UPDATE trailers SET inspection_set_at=unixepoch() WHERE id=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER trailers_inspection_changed AFTER UPDATE OF inspection_date ON trailers
WHEN NEW.inspection_date IS NOT OLD.inspection_date
BEGIN
  UPDATE trailers SET inspection_set_at=CASE WHEN NEW.inspection_date IS NULL THEN NULL ELSE unixepoch() END WHERE id=NEW.id;
END;
