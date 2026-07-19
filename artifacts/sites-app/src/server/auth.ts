import {
  ApiError,
  OWNER_ADMIN_EMAIL,
  PLAN_FEATURES,
  all,
  bindings,
  database,
  first,
  newId,
  normalizeEmail,
  now,
  publicRole,
  run,
  type InternalRole,
  type Plan,
} from "./core";

const SESSION_COOKIE = "spark_session";
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

type UserRow = {
  uid: string;
  email: string;
  normalized_email: string;
  display_name: string;
  email_verified: number;
  profile_complete: number;
  direct_plan: Plan | null;
  password_hash: string | null;
  provider: string;
};

export type Session = {
  uid: string;
  email: string;
  normalizedEmail: string;
  displayName: string;
  emailVerified: boolean;
  profileComplete: boolean;
  role: InternalRole;
  plan: Plan;
  blocked: boolean;
  blockReason: string | null;
  sessionId: string;
  provider: string;
};

function bytesToBase64(bytes: Uint8Array): string {
  let raw = "";
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw);
}

function base64ToBytes(value: string): Uint8Array {
  const raw = atob(value);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return bytesToBase64(new Uint8Array(digest));
}

export async function secureTokenEquals(
  provided: string,
  expected: string,
): Promise<boolean> {
  const [providedHash, expectedHash] = await Promise.all([
    hashToken(provided),
    hashToken(expected),
  ]);
  if (providedHash.length !== expectedHash.length) return false;
  let difference = 0;
  for (let index = 0; index < providedHash.length; index += 1)
    difference |= providedHash.charCodeAt(index) ^ expectedHash.charCodeAt(index);
  return difference === 0;
}

export async function hashPassword(password: string): Promise<string> {
  if (
    password.length < 10 ||
    password.length > 200 ||
    !/[a-z]/i.test(password) ||
    !/\d/.test(password)
  ) {
    throw new ApiError(
      400,
      "WEAK_PASSWORD",
      "Use at least 10 characters with a letter and number.",
    );
  }
  const pepper = bindings().PASSWORD_PEPPER;
  if (!pepper)
    throw new ApiError(
      503,
      "PASSWORD_AUTH_NOT_READY",
      "Password authentication is not configured yet.",
    );
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(`${password}\u0000${pepper}`),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 20_000 },
    key,
    256,
  );
  return `pbkdf2-sha256-peppered$20000$${bytesToBase64(salt)}$${bytesToBase64(new Uint8Array(bits))}`;
}

export async function verifyPassword(
  password: string,
  encoded: string,
): Promise<boolean> {
  const [algorithm, rawIterations, rawSalt, expected] = encoded.split("$");
  if (
    algorithm !== "pbkdf2-sha256-peppered" ||
    !rawIterations ||
    !rawSalt ||
    !expected
  )
    return false;
  const iterations = Number(rawIterations);
  if (!Number.isInteger(iterations) || iterations < 20_000) return false;
  const pepper = bindings().PASSWORD_PEPPER;
  if (!pepper)
    throw new ApiError(
      503,
      "PASSWORD_AUTH_NOT_READY",
      "Password authentication is not configured yet.",
    );
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(`${password}\u0000${pepper}`),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const salt = Uint8Array.from(base64ToBytes(rawSalt)).buffer;
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt, iterations },
      key,
      256,
    ),
  );
  const expectedBytes = base64ToBytes(expected);
  if (bits.length !== expectedBytes.length) return false;
  let difference = 0;
  for (let index = 0; index < bits.length; index += 1)
    difference |= bits[index] ^ expectedBytes[index];
  return difference === 0;
}

function cookies(request: Request): Map<string, string> {
  const result = new Map<string, string>();
  for (const item of (request.headers.get("cookie") ?? "").split(";")) {
    const separator = item.indexOf("=");
    if (separator < 0) continue;
    result.set(
      item.slice(0, separator).trim(),
      decodeURIComponent(item.slice(separator + 1).trim()),
    );
  }
  return result;
}

function setSessionCookie(headers: Headers, token: string): void {
  headers.append(
    "set-cookie",
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; Secure; SameSite=Lax`,
  );
}

export function clearSessionCookie(headers: Headers): void {
  headers.append(
    "set-cookie",
    `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
  );
}

function requestNetwork(request: Request) {
  const header = (name: string) => request.headers.get(name);
  const latitude = Number(
    header("x-vercel-ip-latitude") ?? header("cf-iplatitude"),
  );
  const longitude = Number(
    header("x-vercel-ip-longitude") ?? header("cf-iplongitude"),
  );
  return {
    ip:
      header("cf-connecting-ip") ??
      header("x-forwarded-for")?.split(",")[0]?.trim() ??
      null,
    userAgent: header("user-agent"),
    country: header("cf-ipcountry") ?? header("x-vercel-ip-country"),
    region: header("x-vercel-ip-country-region"),
    city: header("x-vercel-ip-city"),
    latitude: Number.isFinite(latitude) ? latitude : null,
    longitude: Number.isFinite(longitude) ? longitude : null,
  };
}

async function entitlements(
  user: UserRow,
): Promise<{
  role: InternalRole;
  plan: Plan;
  blocked: boolean;
  blockReason: string | null;
}> {
  const db = await database();
  const block = await first<{ blocked: number; reason: string | null }>(
    db,
    "SELECT blocked,reason FROM access_control WHERE normalized_email=?",
    [user.normalized_email],
  );
  const isOwner =
    user.email_verified === 1 && user.normalized_email === OWNER_ADMIN_EMAIL;
  const administrator = isOwner
    ? null
    : await first<{
        internal_role: "admin" | "restricted_admin";
        active: number;
      }>(
        db,
        "SELECT internal_role,active FROM administrators WHERE normalized_email=?",
        [user.normalized_email],
      );
  const invite = await first<{ plan: "basic" | "pro" }>(
    db,
    `SELECT r.plan FROM subscription_invitation_redemptions r
    JOIN subscription_invitations i ON i.code=r.code
    WHERE r.user_id=? AND i.active=1 AND (i.expires_at IS NULL OR i.expires_at>?)
    ORDER BY CASE r.plan WHEN 'pro' THEN 2 ELSE 1 END DESC LIMIT 1`,
    [user.uid, now()],
  );
  const role: InternalRole = isOwner
    ? "owner"
    : administrator?.active === 1
      ? administrator.internal_role
      : "user";
  const plan: Plan = isOwner
    ? "pro"
    : (user.direct_plan ?? invite?.plan ?? "free");
  return {
    role,
    plan,
    blocked: !isOwner && block?.blocked === 1,
    blockReason: block?.reason ?? null,
  };
}

async function startTrackedSession(
  request: Request,
  userId: string,
  provider: string,
  headers: Headers,
  withToken: boolean,
): Promise<{ id: string; token?: string }> {
  const db = await database();
  const id = newId();
  const token = withToken ? `${newId()}${newId()}` : undefined;
  const network = requestNetwork(request);
  const timestamp = now();
  const expires = new Date(
    Date.now() + SESSION_TTL_SECONDS * 1000,
  ).toISOString();
  await db.batch([
    db
      .prepare(
        `INSERT INTO login_sessions(id,owner_id,token_hash,provider,user_agent,ip_address,country_code,region,city,latitude,longitude,started_at,last_seen_at,expires_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(
        id,
        userId,
        token ? await hashToken(token) : null,
        provider,
        network.userAgent,
        network.ip,
        network.country,
        network.region,
        network.city,
        network.latitude,
        network.longitude,
        timestamp,
        timestamp,
        expires,
      ),
    db
      .prepare(
        `INSERT INTO network_access_logs(owner_id,session_id,event_type,ip_address,user_agent,country_code,region,city,latitude,longitude,occurred_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(
        userId,
        id,
        "login",
        network.ip,
        network.userAgent,
        network.country,
        network.region,
        network.city,
        network.latitude,
        network.longitude,
        timestamp,
      ),
  ]);
  if (token) setSessionCookie(headers, token);
  return { id, token };
}

export async function startNativeSession(
  request: Request,
  userId: string,
  provider: string,
  headers: Headers,
): Promise<string> {
  return (await startTrackedSession(request, userId, provider, headers, true))
    .id;
}

export async function resolveSession(
  request: Request,
  responseHeaders = new Headers(),
): Promise<Session | null> {
  const db = await database();
  const token = cookies(request).get(SESSION_COOKIE);
  if (!token) return null;
  const found = await first<
    UserRow & { session_id: string; session_provider: string }
  >(
    db,
    `SELECT u.*,s.id AS session_id,s.provider AS session_provider FROM login_sessions s
    JOIN users u ON u.uid=s.owner_id WHERE s.token_hash=? AND s.ended_at IS NULL AND s.expires_at>? AND u.deleted_at IS NULL`,
    [await hashToken(token), now()],
  );
  if (!found) return null;
  const user = found;
  const sessionId = found.session_id;
  const provider = found.session_provider;
  const effective = await entitlements(user);
  if (!effective.blocked)
    await run(db, "UPDATE login_sessions SET last_seen_at=? WHERE id=?", [
      now(),
      sessionId,
    ]);
  return {
    uid: user.uid,
    email: user.email,
    normalizedEmail: user.normalized_email,
    displayName: user.display_name,
    emailVerified: user.email_verified === 1,
    profileComplete: user.profile_complete === 1,
    role: effective.role,
    plan: effective.plan,
    blocked: effective.blocked,
    blockReason: effective.blockReason,
    sessionId,
    provider,
  };
}

export function authPayload(session: Session | null) {
  if (!session) return { authenticated: false as const };
  return {
    authenticated: true as const,
    user: {
      uid: session.uid,
      email: session.email,
      displayName: session.displayName,
      emailVerified: session.emailVerified,
      profileComplete: session.profileComplete,
    },
    role: publicRole(session.role),
    internalRole: session.role,
    plan: session.plan,
    features: PLAN_FEATURES[session.plan],
    blocked: session.blocked,
    blockReason: session.blockReason,
    provider: session.provider,
  };
}

export async function requireSession(
  request: Request,
  headers = new Headers(),
): Promise<Session> {
  const session = await resolveSession(request, headers);
  if (!session)
    throw new ApiError(401, "AUTH_REQUIRED", "Please sign in first.");
  if (session.blocked)
    throw new ApiError(
      403,
      "ACCOUNT_BLOCKED",
      session.blockReason || "This account is blocked.",
    );
  if (!session.emailVerified && session.provider !== "password")
    throw new ApiError(
      403,
      "EMAIL_VERIFICATION_REQUIRED",
      "Verify your email before using private features.",
    );
  return session;
}

export function requirePlan(session: Session, minimum: "basic" | "pro"): void {
  const rank = { free: 0, basic: 1, pro: 2 };
  if (rank[session.plan] < rank[minimum])
    throw new ApiError(
      403,
      "PLAN_REQUIRED",
      `${minimum === "pro" ? "Pro" : "Basic"} access is required.`,
    );
}

export function requireRole(session: Session, roles: InternalRole[]): void {
  if (!roles.includes(session.role))
    throw new ApiError(
      403,
      "ADMIN_REQUIRED",
      "You do not have permission for this operation.",
    );
}

export async function rateLimit(
  request: Request,
  bucket: string,
  maximum: number,
  windowMs: number,
  userId?: string,
): Promise<void> {
  const db = await database();
  const network = requestNetwork(request);
  const keyMaterial = `${bucket}:${userId ?? network.ip ?? "unknown"}`;
  const key = await hashToken(keyMaterial);
  const timestamp = now();
  const reset = new Date(Date.now() + windowMs).toISOString();
  await run(
    db,
    `INSERT INTO rate_limits(bucket_key,attempt_count,reset_at) VALUES(?,1,?)
    ON CONFLICT(bucket_key) DO UPDATE SET attempt_count=CASE WHEN reset_at<=? THEN 1 ELSE attempt_count+1 END,
    reset_at=CASE WHEN reset_at<=? THEN excluded.reset_at ELSE reset_at END`,
    [key, reset, timestamp, timestamp],
  );
  const state = await first<{ attempt_count: number; reset_at: string }>(
    db,
    "SELECT attempt_count,reset_at FROM rate_limits WHERE bucket_key=?",
    [key],
  );
  if (state && state.reset_at > timestamp && state.attempt_count > maximum)
    throw new ApiError(
      429,
      "RATE_LIMITED",
      "Too many attempts. Please wait and try again.",
    );
}

export async function verifyTurnstile(
  token: unknown,
  request: Request,
): Promise<void> {
  const secret = bindings().TURNSTILE_SECRET_KEY;
  if (!secret) return;
  if (typeof token !== "string" || token.length < 10)
    throw new ApiError(
      400,
      "BOT_CHECK_REQUIRED",
      "Complete the bot-protection check.",
    );
  const form = new FormData();
  form.set("secret", secret);
  form.set("response", token);
  const ip = requestNetwork(request).ip;
  if (ip) form.set("remoteip", ip);
  const response = await fetch(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    { method: "POST", body: form },
  );
  const result = (await response.json()) as { success?: boolean };
  if (!result.success)
    throw new ApiError(
      400,
      "BOT_CHECK_FAILED",
      "The bot-protection check failed. Please retry.",
    );
}

export async function sendEmail(input: {
  to: string;
  subject: string;
  html: string;
}): Promise<boolean> {
  const configuration = bindings();
  if (!configuration.RESEND_API_KEY || !configuration.EMAIL_FROM) return false;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${configuration.RESEND_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from: configuration.EMAIL_FROM,
      to: [input.to],
      subject: input.subject,
      html: input.html,
    }),
  });
  return response.ok;
}

export async function audit(
  request: Request,
  actorId: string | null,
  action: string,
  targetType?: string,
  targetId?: string,
  before?: unknown,
  after?: unknown,
): Promise<void> {
  const db = await database();
  await run(
    db,
    "INSERT INTO audit_logs(actor_id,action,target_type,target_id,before_state,after_state,ip_address,created_at) VALUES(?,?,?,?,?,?,?,?)",
    [
      actorId,
      action,
      targetType ?? null,
      targetId ?? null,
      before === undefined ? null : JSON.stringify(before),
      after === undefined ? null : JSON.stringify(after),
      requestNetwork(request).ip,
      now(),
    ],
  );
}

export async function activity(
  ownerId: string,
  action: string,
  entityType?: string,
  entityId?: string,
  summary?: string,
  metadata: unknown = {},
): Promise<void> {
  const db = await database();
  await run(
    db,
    "INSERT INTO activity_history(owner_id,action,entity_type,entity_id,summary,metadata,created_at) VALUES(?,?,?,?,?,?,?)",
    [
      ownerId,
      action,
      entityType ?? null,
      entityId ?? null,
      summary ?? null,
      JSON.stringify(metadata),
      now(),
    ],
  );
}

export async function endSession(session: Session): Promise<void> {
  const db = await database();
  await run(db, "UPDATE login_sessions SET ended_at=? WHERE id=?", [
    now(),
    session.sessionId,
  ]);
}

export async function activeSessionsFor(userId: string) {
  const db = await database();
  return all<Record<string, unknown> & { id: string }>(
    db,
    "SELECT id,provider,user_agent,ip_address,country_code,region,city,latitude,longitude,started_at,last_seen_at,ended_at FROM login_sessions WHERE owner_id=? ORDER BY started_at DESC LIMIT 100",
    [userId],
  );
}
