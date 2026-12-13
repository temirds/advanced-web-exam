CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX requests_created_idx  ON requests (created_at DESC, id DESC);
CREATE INDEX requests_status_idx   ON requests (status, created_at DESC);
CREATE INDEX requests_author_idx   ON requests (author_id, created_at DESC);
CREATE INDEX requests_assignee_idx ON requests (assignee_id);
CREATE INDEX requests_search_idx   ON requests USING gin ((title || ' ' || address) gin_trgm_ops);
CREATE INDEX comments_request_idx  ON comments (request_id);
CREATE INDEX events_request_idx    ON status_events (request_id);
