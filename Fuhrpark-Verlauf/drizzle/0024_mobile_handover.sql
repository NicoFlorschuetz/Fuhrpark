CREATE TABLE mobile_state(id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL);
--> statement-breakpoint
INSERT INTO mobile_state(id,revision) VALUES(1,1);
--> statement-breakpoint
CREATE TABLE vehicle_handovers(id TEXT PRIMARY KEY, vehicle_id TEXT NOT NULL, account_id TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('fleet','material')), revision INTEGER NOT NULL, snapshot TEXT NOT NULL, seen_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TRIGGER mobile_revision_vehicles_insert AFTER INSERT ON vehicles
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_vehicles_update AFTER UPDATE ON vehicles
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_vehicles_delete AFTER DELETE ON vehicles
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_trailers_insert AFTER INSERT ON trailers
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_trailers_update AFTER UPDATE ON trailers
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_trailers_delete AFTER DELETE ON trailers
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_vehicle_defects_insert AFTER INSERT ON vehicle_defects
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_vehicle_defects_update AFTER UPDATE ON vehicle_defects
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_vehicle_defects_delete AFTER DELETE ON vehicle_defects
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_material_reports_insert AFTER INSERT ON material_reports
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_material_reports_update AFTER UPDATE ON material_reports
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_material_reports_delete AFTER DELETE ON material_reports
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_workshop_visits_insert AFTER INSERT ON workshop_visits
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_workshop_visits_update AFTER UPDATE ON workshop_visits
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_workshop_visits_delete AFTER DELETE ON workshop_visits
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_requests_insert AFTER INSERT ON requests
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_requests_update AFTER UPDATE ON requests
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_requests_delete AFTER DELETE ON requests
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_settings_insert AFTER INSERT ON settings
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_settings_update AFTER UPDATE ON settings
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mobile_revision_settings_delete AFTER DELETE ON settings
BEGIN UPDATE mobile_state SET revision=revision+1 WHERE id=1; END;
