CREATE TABLE vehicles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('KTW', 'RTW', 'MTW', 'ELW', 'GW', 'Kommandowagen')),
  inspection_date TEXT
);
--> statement-breakpoint
INSERT INTO vehicles (id, name, type) VALUES
  ('AK Wü 41/71/70', 'AK Wü 41/71/70', 'RTW'),
  ('AK Wü 41/72/1', 'AK Wü 41/72/1', 'KTW'),
  ('AK Wü 41/19/1', 'AK Wü 41/19/1', 'MTW');
