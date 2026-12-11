-- Benutzerliste mit Rollen. Ersetzt die beiden Einzeladressen adminEmail und materialManagerEmail.
CREATE TABLE users (
  email TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  roles TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
INSERT INTO users(email,roles)
  SELECT lower(trim(json_extract(value,'$'))),'["admin"]' FROM settings
  WHERE name='adminEmail' AND json_type(value)='text' AND trim(json_extract(value,'$'))<>'';
INSERT INTO users(email,roles)
  SELECT lower(trim(json_extract(value,'$'))),'["material"]' FROM settings
  WHERE name='materialManagerEmail' AND json_type(value)='text' AND trim(json_extract(value,'$'))<>''
  ON CONFLICT(email) DO UPDATE SET roles=json_insert(users.roles,'$[#]','material');
