PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL COLLATE NOCASE UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'supply_manager', 'sales')),
  division TEXT CHECK (division IN ('solar', 'batteries', 'equipment') OR division IS NULL),
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_iterations INTEGER NOT NULL,
  disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  all_divisions INTEGER NOT NULL DEFAULT 0 CHECK (all_divisions IN (0, 1)),
  can_view_finance INTEGER NOT NULL DEFAULT 0 CHECK (can_view_finance IN (0, 1)),
  divisions_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(divisions_json) AND json_type(divisions_json) = 'array'),
  CHECK ((role = 'sales' AND division IS NOT NULL) OR (role <> 'sales' AND division IS NULL))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS login_attempts (
  key_hash TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  window_started_at TEXT NOT NULL,
  blocked_until TEXT
);

CREATE TABLE IF NOT EXISTS shipments (
  id TEXT PRIMARY KEY,
  division TEXT NOT NULL CHECK (division IN ('solar', 'batteries', 'equipment')),
  reference TEXT NOT NULL,
  customer TEXT NOT NULL DEFAULT '',
  origin TEXT NOT NULL DEFAULT '',
  destination TEXT NOT NULL DEFAULT '',
  carrier TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  container_no TEXT NOT NULL DEFAULT '',
  bill_of_lading TEXT NOT NULL DEFAULT '',
  eta TEXT,
  status TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'in_transit', 'customs', 'arrived', 'delivered', 'exception')),
  notes TEXT NOT NULL DEFAULT '',
  contents_json TEXT NOT NULL DEFAULT '[]',
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  submission_date TEXT NOT NULL DEFAULT '',
  supplier TEXT NOT NULL DEFAULT '',
  finance_json TEXT NOT NULL DEFAULT '{}',
  UNIQUE(division, reference)
);
CREATE INDEX IF NOT EXISTS shipments_division_updated_idx ON shipments(division, updated_at DESC);
CREATE INDEX IF NOT EXISTS shipments_status_idx ON shipments(status);

CREATE TABLE IF NOT EXISTS shipment_events (
  id TEXT PRIMARY KEY,
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,
  summary TEXT NOT NULL,
  changes_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS shipment_events_time_idx ON shipment_events(shipment_id, created_at DESC);

CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  finance_only INTEGER NOT NULL DEFAULT 0 CHECK (finance_only IN (0, 1))
);
CREATE INDEX IF NOT EXISTS attachments_shipment_idx ON attachments(shipment_id, created_at DESC);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  division TEXT NOT NULL CHECK (division IN ('solar', 'batteries', 'equipment')),
  reference TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'reviewing', 'accepted', 'declined', 'converted')),
  submitted_by TEXT NOT NULL REFERENCES users(id),
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS orders_division_created_idx ON orders(division, created_at DESC);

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
