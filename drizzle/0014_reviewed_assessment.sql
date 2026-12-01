ALTER TABLE vehicle_defects ADD COLUMN reviewed_assessment TEXT CHECK (reviewed_assessment IN ('Ja','Bedingt','Nein','Unsicher'));
