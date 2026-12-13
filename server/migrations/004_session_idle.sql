-- A session ends after a period without any action by the person, not only at its absolute expiry.
ALTER TABLE sessions ADD COLUMN last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now();
