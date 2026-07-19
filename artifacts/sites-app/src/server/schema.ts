const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  uid TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  normalized_email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  google_subject TEXT UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  phone TEXT,
  country_code TEXT,
  occupation TEXT,
  organization TEXT,
  avatar_url TEXT,
  provider TEXT NOT NULL DEFAULT 'password',
  provider_ids TEXT NOT NULL DEFAULT '[]',
  email_verified INTEGER NOT NULL DEFAULT 0,
  profile_complete INTEGER NOT NULL DEFAULT 0,
  direct_plan TEXT CHECK (direct_plan IN ('basic','pro')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_login_at TEXT,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS administrators (
  normalized_email TEXT PRIMARY KEY,
  internal_role TEXT NOT NULL CHECK (internal_role IN ('admin','restricted_admin')),
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES users(uid) ON DELETE SET NULL,
  updated_by TEXT REFERENCES users(uid) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS access_control (
  normalized_email TEXT PRIMARY KEY,
  blocked INTEGER NOT NULL DEFAULT 1,
  reason TEXT,
  blocked_by TEXT REFERENCES users(uid) ON DELETE SET NULL,
  blocked_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS email_directory (
  normalized_email TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL UNIQUE REFERENCES users(uid) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  searchable INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify_email','change_email','reset_password')),
  token_hash TEXT NOT NULL UNIQUE,
  pending_email TEXT,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_sessions (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  token_hash TEXT UNIQUE,
  provider TEXT NOT NULL DEFAULT 'password',
  user_agent TEXT,
  ip_address TEXT,
  country_code TEXT,
  region TEXT,
  city TEXT,
  latitude REAL,
  longitude REAL,
  started_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  ended_at TEXT,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS network_access_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT REFERENCES users(uid) ON DELETE SET NULL,
  session_id TEXT REFERENCES login_sessions(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  country_code TEXT,
  region TEXT,
  city TEXT,
  latitude REAL,
  longitude REAL,
  success INTEGER NOT NULL DEFAULT 1,
  details TEXT NOT NULL DEFAULT '{}',
  occurred_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY,
  attempt_count INTEGER NOT NULL DEFAULT 1,
  reset_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscription_invitations (
  code TEXT PRIMARY KEY,
  plan TEXT NOT NULL CHECK (plan IN ('basic','pro')),
  label TEXT,
  max_redemptions INTEGER NOT NULL CHECK (max_redemptions > 0),
  active INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT,
  created_by TEXT REFERENCES users(uid) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscription_invitation_redemptions (
  code TEXT NOT NULL REFERENCES subscription_invitations(code) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  plan TEXT NOT NULL CHECK (plan IN ('basic','pro')),
  redeemed_at TEXT NOT NULL,
  PRIMARY KEY (code,user_id)
);

CREATE TABLE IF NOT EXISTS saved_records (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  name TEXT NOT NULL,
  record_type TEXT NOT NULL DEFAULT 'simulation',
  schema_version INTEGER NOT NULL DEFAULT 1,
  input_snapshot TEXT NOT NULL DEFAULT '{}',
  output_snapshot TEXT NOT NULL DEFAULT '{}',
  notes TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  summary TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS friend_requests (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  pair_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','cancelled')),
  created_at TEXT NOT NULL,
  responded_at TEXT,
  CHECK (sender_id <> recipient_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS friend_requests_one_pending ON friend_requests(pair_key) WHERE status='pending';

CREATE TABLE IF NOT EXISTS friendships (
  user_a TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  user_b TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_a,user_b),
  CHECK (user_a < user_b)
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('direct','group')),
  title TEXT,
  created_by TEXT REFERENCES users(uid) ON DELETE SET NULL,
  direct_key TEXT UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  member_role TEXT NOT NULL DEFAULT 'member' CHECK (member_role IN ('owner','member')),
  joined_at TEXT NOT NULL,
  left_at TEXT,
  last_read_at TEXT,
  PRIMARY KEY (conversation_id,user_id)
);

CREATE TABLE IF NOT EXISTS conversation_messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id TEXT REFERENCES users(uid) ON DELETE SET NULL,
  body TEXT NOT NULL,
  attachment_key TEXT,
  attachment_name TEXT,
  attachment_type TEXT,
  attachment_size INTEGER,
  created_at TEXT NOT NULL,
  edited_at TEXT,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS shared_records (
  id TEXT PRIMARY KEY,
  record_id TEXT NOT NULL REFERENCES saved_records(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  permission TEXT NOT NULL DEFAULT 'view' CHECK (permission IN ('view','copy')),
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (record_id,recipient_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  payload TEXT NOT NULL DEFAULT '{}',
  read_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS support_messages (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','closed')),
  assigned_to TEXT REFERENCES users(uid) ON DELETE SET NULL,
  admin_notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS support_attachments (
  id TEXT PRIMARY KEY,
  support_id TEXT NOT NULL REFERENCES support_messages(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS simulation_runs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  stage INTEGER NOT NULL,
  source_run_id TEXT REFERENCES simulation_runs(id) ON DELETE SET NULL,
  processed_map_key TEXT,
  mask_key TEXT,
  result_key TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  params TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  execution_time_ms INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT REFERENCES users(uid) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  before_state TEXT,
  after_state TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  owner_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  key TEXT NOT NULL,
  operation TEXT NOT NULL,
  response TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_id,key,operation)
);

CREATE TABLE IF NOT EXISTS aggregate_statistics (
  day TEXT PRIMARY KEY,
  signups INTEGER NOT NULL DEFAULT 0,
  active_users INTEGER NOT NULL DEFAULT 0,
  simulations INTEGER NOT NULL DEFAULT 0,
  saves INTEGER NOT NULL DEFAULT 0,
  support_requests INTEGER NOT NULL DEFAULT 0,
  calculated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS users_email_idx ON users(normalized_email);
CREATE INDEX IF NOT EXISTS login_sessions_owner_active ON login_sessions(owner_id,last_seen_at DESC) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS network_logs_owner_time ON network_access_logs(owner_id,occurred_at DESC);
CREATE INDEX IF NOT EXISTS redemptions_user_time ON subscription_invitation_redemptions(user_id,redeemed_at DESC);
CREATE INDEX IF NOT EXISTS saved_records_owner_time ON saved_records(owner_id,updated_at DESC);
CREATE INDEX IF NOT EXISTS activity_owner_time ON activity_history(owner_id,created_at DESC);
CREATE INDEX IF NOT EXISTS friend_requests_recipient ON friend_requests(recipient_id,status,created_at DESC);
CREATE INDEX IF NOT EXISTS conversation_members_user ON conversation_members(user_id,joined_at DESC) WHERE left_at IS NULL;
CREATE INDEX IF NOT EXISTS conversation_messages_time ON conversation_messages(conversation_id,created_at DESC);
CREATE INDEX IF NOT EXISTS shared_records_recipient ON shared_records(recipient_id,created_at DESC) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS notifications_owner_unread ON notifications(owner_id,created_at DESC) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS support_status_time ON support_messages(status,created_at DESC);
CREATE INDEX IF NOT EXISTS simulation_owner_stage_time ON simulation_runs(owner_id,stage,created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_time ON audit_logs(created_at DESC);
`;

let initialized: Promise<void> | undefined;

async function initializeSchema(database: D1Database): Promise<void> {
  const statements = SCHEMA.split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);
  for (let index = 0; index < statements.length; index += 40) {
    await database.batch(
      statements
        .slice(index, index + 40)
        .map((statement) => database.prepare(statement)),
    );
  }
}

export function ensureSchema(database: D1Database): Promise<void> {
  initialized ??= initializeSchema(database).catch((error) => {
    initialized = undefined;
    throw error;
  });
  return initialized;
}
