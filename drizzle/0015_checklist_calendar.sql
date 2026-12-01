CREATE TABLE task_checkmarks (task_key TEXT PRIMARY KEY, revision TEXT NOT NULL);
--> statement-breakpoint
ALTER TABLE workshop_visits ADD COLUMN calendar_repair_after INTEGER;
--> statement-breakpoint
UPDATE workshop_visits SET version=version+1, calendar_repair_after=0
WHERE status='In der Werkstatt' OR (status='Geplant' AND finish IS NULL);
