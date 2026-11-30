CREATE TABLE workshop_directory (
  name_key TEXT NOT NULL,
  kind_key TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  PRIMARY KEY (name_key, kind_key)
);
