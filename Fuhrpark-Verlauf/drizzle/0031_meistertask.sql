-- Verknüpfung von Mängeln mit Aufgaben in MeisterTask (meistertask.mjs).
-- state: pending (noch anzulegen), linked (Aufgabe besteht, Erledigt-Abgleich läuft), done (abgeschlossen),
-- failed (Anlegen nach mehreren Versuchen gescheitert), skipped (Bereich inzwischen ausgeschaltet).
CREATE TABLE meistertask_tasks (
  report_id TEXT NOT NULL,
  area TEXT NOT NULL,
  task_id INTEGER,
  task_token TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  retry_at INTEGER NOT NULL DEFAULT 0,
  checked_at INTEGER NOT NULL DEFAULT 0,
  error TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (report_id,area)
);
--> statement-breakpoint
CREATE INDEX meistertask_tasks_state ON meistertask_tasks(state,retry_at);
