CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  sid TEXT UNIQUE,
  created INTEGER,
  name TEXT,
  email TEXT,
  address TEXT,
  books INTEGER,
  paid INTEGER,
  contribution INTEGER,
  note TEXT,
  status TEXT,
  shipment TEXT,
  rate TEXT,
  service TEXT,
  postage INTEGER,
  expires INTEGER,
  tracking TEXT,
  label_key TEXT,
  mode TEXT,
  payment_intent TEXT
);

CREATE TABLE inventory (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  supply INTEGER,
  sold INTEGER NOT NULL DEFAULT 0,
  reserved INTEGER NOT NULL DEFAULT 0
);

INSERT INTO inventory (id, supply, sold, reserved) VALUES (1, NULL, 0, 0);

CREATE TABLE reservations (
  sid TEXT PRIMARY KEY,
  books INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  state TEXT NOT NULL
);

CREATE TABLE admin_sessions (
  token_hash TEXT PRIMARY KEY,
  expires INTEGER NOT NULL
);

CREATE TABLE login_attempts (
  ip TEXT NOT NULL,
  at INTEGER NOT NULL
);

CREATE INDEX login_attempts_ip_at ON login_attempts (ip, at);

CREATE TABLE stripe_events (
  id TEXT PRIMARY KEY,
  created INTEGER NOT NULL
);
