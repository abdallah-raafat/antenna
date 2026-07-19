CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  uid uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  normalized_email text NOT NULL UNIQUE,
  password_hash text,
  google_subject text UNIQUE,
  display_name text NOT NULL DEFAULT '',
  phone text,
  country_code char(2),
  organization text,
  avatar_url text,
  email_verified boolean NOT NULL DEFAULT false,
  profile_complete boolean NOT NULL DEFAULT false,
  direct_plan text CHECK (direct_plan IN ('basic', 'pro')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz,
  deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS administrators (
  normalized_email text PRIMARY KEY,
  internal_role text NOT NULL CHECK (internal_role IN ('admin', 'restricted_admin')),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(uid) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS access_control (
  normalized_email text PRIMARY KEY,
  blocked boolean NOT NULL DEFAULT true,
  reason text,
  blocked_by uuid REFERENCES users(uid) ON DELETE SET NULL,
  blocked_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS email_directory (
  normalized_email text PRIMARY KEY,
  owner_id uuid NOT NULL UNIQUE REFERENCES users(uid) ON DELETE CASCADE,
  display_name text NOT NULL,
  avatar_url text,
  searchable boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify_email', 'change_email', 'reset_password')),
  token_hash text NOT NULL UNIQUE,
  pending_email text,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS login_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  user_agent text,
  ip_address inet,
  country_code char(2),
  region text,
  city text,
  latitude numeric(9,6),
  longitude numeric(9,6),
  started_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS network_access_logs (
  id bigserial PRIMARY KEY,
  owner_id uuid REFERENCES users(uid) ON DELETE SET NULL,
  session_id uuid REFERENCES login_sessions(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  ip_address inet,
  user_agent text,
  country_code char(2),
  region text,
  city text,
  latitude numeric(9,6),
  longitude numeric(9,6),
  success boolean NOT NULL DEFAULT true,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS subscription_invitations (
  code text PRIMARY KEY,
  plan text NOT NULL CHECK (plan IN ('basic', 'pro')),
  label text,
  max_redemptions integer NOT NULL CHECK (max_redemptions > 0),
  redemption_count integer NOT NULL DEFAULT 0 CHECK (redemption_count >= 0),
  active boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  created_by uuid REFERENCES users(uid) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS subscription_invitation_redemptions (
  code text NOT NULL REFERENCES subscription_invitations(code) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  plan text NOT NULL CHECK (plan IN ('basic', 'pro')),
  redeemed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (code, user_id)
);

CREATE TABLE IF NOT EXISTS saved_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  name text NOT NULL,
  record_type text NOT NULL DEFAULT 'simulation',
  schema_version integer NOT NULL DEFAULT 1,
  input_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  output_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes text,
  tags text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS activity_history (
  id bigserial PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  action text NOT NULL,
  entity_type text,
  entity_id text,
  summary text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS friend_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  CHECK (sender_id <> recipient_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS friend_requests_one_pending
  ON friend_requests (LEAST(sender_id, recipient_id), GREATEST(sender_id, recipient_id))
  WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS friendships (
  user_a uuid NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  user_b uuid NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_a, user_b),
  CHECK (user_a < user_b)
);

CREATE TABLE IF NOT EXISTS conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('direct', 'group')),
  title text,
  created_by uuid REFERENCES users(uid) ON DELETE SET NULL,
  direct_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  member_role text NOT NULL DEFAULT 'member' CHECK (member_role IN ('owner', 'member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  last_read_at timestamptz,
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS conversation_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES users(uid) ON DELETE SET NULL,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now(),
  edited_at timestamptz,
  deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS shared_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id uuid NOT NULL REFERENCES saved_records(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  permission text NOT NULL DEFAULT 'view' CHECK (permission IN ('view', 'copy')),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (record_id, recipient_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  category text NOT NULL,
  title text NOT NULL,
  body text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  subject text NOT NULL,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'closed')),
  assigned_to uuid REFERENCES users(uid) ON DELETE SET NULL,
  admin_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id bigserial PRIMARY KEY,
  actor_id uuid REFERENCES users(uid) ON DELETE SET NULL,
  action text NOT NULL,
  target_type text,
  target_id text,
  before_state jsonb,
  after_state jsonb,
  ip_address inet,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  owner_id uuid NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  key text NOT NULL,
  operation text NOT NULL,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, key, operation)
);

CREATE TABLE IF NOT EXISTS aggregate_statistics (
  day date PRIMARY KEY,
  signups integer NOT NULL DEFAULT 0,
  active_users integer NOT NULL DEFAULT 0,
  simulations integer NOT NULL DEFAULT 0,
  saves integer NOT NULL DEFAULT 0,
  support_requests integer NOT NULL DEFAULT 0,
  calculated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS login_sessions_owner_active ON login_sessions(owner_id, last_seen_at DESC) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS network_logs_owner_time ON network_access_logs(owner_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS network_logs_time ON network_access_logs(occurred_at DESC);
CREATE INDEX IF NOT EXISTS redemptions_user_time ON subscription_invitation_redemptions(user_id, redeemed_at DESC);
CREATE INDEX IF NOT EXISTS saved_records_owner_time ON saved_records(owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS activity_owner_time ON activity_history(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS friend_requests_recipient ON friend_requests(recipient_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS conversation_members_user ON conversation_members(user_id, joined_at DESC) WHERE left_at IS NULL;
CREATE INDEX IF NOT EXISTS conversation_messages_conversation_time ON conversation_messages(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS shared_records_recipient ON shared_records(recipient_id, created_at DESC) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS notifications_owner_unread ON notifications(owner_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS support_messages_status_time ON support_messages(status, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_time ON audit_logs(created_at DESC);
