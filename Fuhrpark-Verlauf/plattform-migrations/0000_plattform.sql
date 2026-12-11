-- Verzeichnis der Organisationen und Anmeldung zum Plattform-Dashboard.
-- storage: d1:DB (Würzburg), d1:DEMO_DB (Apple-Prüfzugang) oder do (eigenes Durable Object).
CREATE TABLE organizations (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  storage TEXT NOT NULL,
  admin_email TEXT,
  calendar_account TEXT,
  status TEXT NOT NULL DEFAULT 'aktiv',
  created_at INTEGER NOT NULL
);
CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE oauth_states (id TEXT PRIMARY KEY, owner TEXT NOT NULL, verifier TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE rate_limits (bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
INSERT INTO organizations(slug,name,storage,admin_email,calendar_account,status,created_at)
  VALUES('wue','Würzburg','d1:DB',NULL,'juh.fuhrpark@gmail.com','aktiv',1765411200000);
INSERT INTO organizations(slug,name,storage,admin_email,calendar_account,status,created_at)
  VALUES('demo','Demo (App-Prüfung)','d1:DEMO_DB',NULL,NULL,'aktiv',1765411200000);
