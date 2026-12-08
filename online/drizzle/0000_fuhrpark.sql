CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE requests (id TEXT PRIMARY KEY, data TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1);
--> statement-breakpoint
CREATE TABLE oauth_states (id TEXT PRIMARY KEY, owner TEXT NOT NULL, verifier TEXT NOT NULL, expires INTEGER NOT NULL);
