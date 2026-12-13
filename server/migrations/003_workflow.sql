-- Categories are reference data the application cannot work without.
INSERT INTO categories (name) VALUES
  ('Road damage'), ('Street lighting'), ('Waste collection'), ('Water and drainage'), ('Parks and trees')
ON CONFLICT (name) DO NOTHING;

-- The audit trail also records assignment changes and why a request was rejected.
ALTER TABLE status_events ADD COLUMN note TEXT CHECK (length(note) <= 500);
ALTER TABLE status_events
  ADD CONSTRAINT status_events_status_check CHECK (to_status IN ('new','in_progress','resolved','rejected'));

ALTER TABLE requests ADD CONSTRAINT requests_district_check CHECK (district IN
  ('Almaly','Alatau','Auezov','Bostandyk','Medeu','Nauryzbai','Turksib','Zhetysu'));

CREATE INDEX requests_district_idx ON requests (district, created_at DESC);
CREATE INDEX requests_category_idx ON requests (category_id, created_at DESC);
