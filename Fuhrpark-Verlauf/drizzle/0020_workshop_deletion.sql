ALTER TABLE workshop_visits ADD COLUMN delete_pending INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE workshop_visits AS w
SET defects=(SELECT json_group_array(json(j.value)) FROM json_each(w.defects) j
  LEFT JOIN vehicle_defects d ON d.id=json_extract(j.value,'$.id') WHERE d.status IS NOT 'Behoben'),
  delete_pending=NOT EXISTS (SELECT 1 FROM json_each(w.defects) j
    LEFT JOIN vehicle_defects d ON d.id=json_extract(j.value,'$.id') WHERE d.status IS NOT 'Behoben'),
  version=version+1, calendar_repair_after=0
WHERE status='Geplant' AND EXISTS (SELECT 1 FROM json_each(w.defects) j
  JOIN vehicle_defects d ON d.id=json_extract(j.value,'$.id') WHERE d.status='Behoben');
--> statement-breakpoint
UPDATE workshop_visits SET status='Abgesagt' WHERE delete_pending=1;
