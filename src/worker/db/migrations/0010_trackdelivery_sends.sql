-- Idempotency guard for TrackDelivery transactional email sends.
CREATE TABLE trackdelivery_sends (
  idempotency_key TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('processing', 'sent', 'failed')),
  message_id INTEGER,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
