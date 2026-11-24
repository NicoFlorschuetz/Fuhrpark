ALTER TABLE vehicles ADD COLUMN workshop INTEGER NOT NULL DEFAULT 0 CHECK(workshop IN (0,1));
--> statement-breakpoint
CREATE TABLE edit_holds (token TEXT PRIMARY KEY, vehicle TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL, expires INTEGER NOT NULL);
