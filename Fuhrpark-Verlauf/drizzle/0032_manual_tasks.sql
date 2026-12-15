-- Eigene Aufgaben, die die Verwaltung im Web oder in der iOS-App anlegt (neben den automatisch
-- erzeugten Aufgaben aus Anfragen, Mängeln und Werkstattterminen). Abgehakt werden sie wie alle
-- Aufgaben über task_checkmarks; der Schlüssel lautet id/manual/title.
CREATE TABLE manual_tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  due TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
