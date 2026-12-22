-- Additive migration: existing users keep their original division access.
ALTER TABLE users ADD COLUMN all_divisions INTEGER NOT NULL DEFAULT 0 CHECK (all_divisions IN (0, 1));
ALTER TABLE shipments ADD COLUMN submission_date TEXT NOT NULL DEFAULT '';
UPDATE shipments SET submission_date = substr(created_at, 1, 10) WHERE submission_date = '';

CREATE TABLE IF NOT EXISTS order_events (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,
  summary TEXT NOT NULL,
  changes_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS order_events_time_idx ON order_events(order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS update_requests (
  id TEXT PRIMARY KEY,
  shipment_id TEXT REFERENCES shipments(id) ON DELETE CASCADE,
  order_id TEXT REFERENCES orders(id) ON DELETE CASCADE,
  requested_by TEXT NOT NULL REFERENCES users(id),
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered')),
  response TEXT NOT NULL DEFAULT '',
  answered_by TEXT REFERENCES users(id),
  answered_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((shipment_id IS NOT NULL AND order_id IS NULL) OR (shipment_id IS NULL AND order_id IS NOT NULL)),
  CHECK ((status = 'open' AND response = '' AND answered_by IS NULL AND answered_at IS NULL)
      OR (status = 'answered' AND length(trim(response)) > 0 AND answered_by IS NOT NULL AND answered_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS update_requests_time_idx ON update_requests(status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS update_requests_shipment_open_idx ON update_requests(requested_by, shipment_id) WHERE status = 'open' AND shipment_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS update_requests_order_open_idx ON update_requests(requested_by, order_id) WHERE status = 'open' AND order_id IS NOT NULL;
