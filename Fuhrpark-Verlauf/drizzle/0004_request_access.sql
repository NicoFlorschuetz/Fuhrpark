CREATE TABLE request_edit_links (
  token_hash TEXT PRIMARY KEY,
  request_id TEXT,
  group_id TEXT,
  CHECK ((request_id IS NULL) != (group_id IS NULL))
);
