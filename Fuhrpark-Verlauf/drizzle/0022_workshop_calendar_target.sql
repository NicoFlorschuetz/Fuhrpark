ALTER TABLE workshop_visits ADD COLUMN calendar_target TEXT CHECK(calendar_target IN ('fleet','google','both'));
