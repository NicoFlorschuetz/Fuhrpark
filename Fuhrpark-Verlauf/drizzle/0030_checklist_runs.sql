-- Durchgeführte Fahrzeugchecks (Checklisten). Gespeichert werden nur die Abweichungen; die Vorlage
-- selbst liegt in settings.checklistTemplates und kann sich später ändern, daher Titel und Revision als Kopie.
CREATE TABLE checklist_runs (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL,
  template_title TEXT NOT NULL,
  template_revision INTEGER NOT NULL,
  vehicle_id TEXT NOT NULL,
  vehicle_name TEXT NOT NULL,
  checker TEXT NOT NULL,
  submitted_at INTEGER NOT NULL,
  total INTEGER NOT NULL,
  problem_count INTEGER NOT NULL,
  problems TEXT NOT NULL DEFAULT '[]',
  remark TEXT NOT NULL DEFAULT '',
  resolved_at INTEGER,
  resolved_by TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE INDEX checklist_runs_vehicle ON checklist_runs(vehicle_id,template_id,submitted_at);
--> statement-breakpoint
CREATE INDEX checklist_runs_submitted ON checklist_runs(submitted_at);
