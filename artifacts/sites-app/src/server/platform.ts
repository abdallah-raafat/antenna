import {
  ApiError,
  OWNER_ADMIN_EMAIL,
  PLAN_CATALOG,
  PLAN_FEATURES,
  all,
  bindings,
  bodyJson,
  database,
  emailValue,
  first,
  json,
  newId,
  normalizeEmail,
  now,
  pageLimit,
  pairKey,
  parseJson,
  publicRole,
  run,
  textValue,
  type Plan,
} from "./core";
import {
  activeSessionsFor,
  activity,
  audit,
  authPayload,
  clearSessionCookie,
  endSession,
  hashPassword,
  hashToken,
  rateLimit,
  requirePlan,
  requireRole,
  requireSession,
  resolveSession,
  secureTokenEquals,
  sendEmail,
  startNativeSession,
  verifyPassword,
  verifyTurnstile,
  type Session,
} from "./auth";

type UserRecord = {
  uid: string;
  email: string;
  normalized_email: string;
  display_name: string;
  password_hash: string | null;
  provider: string;
  email_verified: number;
  profile_complete: number;
  direct_plan: Plan | null;
};

const MAX_RECORD_BYTES = 2 * 1024 * 1024;
const MAX_GROUP_MEMBERS = 50;
const ALLOWED_OCCUPATIONS = new Set([
  "student",
  "engineer",
  "educator",
  "researcher",
  "developer",
  "designer",
  "professional",
  "hobbyist",
  "other",
]);

function matches(parts: string[], ...expected: string[]): boolean {
  return (
    parts.length === expected.length &&
    expected.every(
      (value, index) => value.startsWith(":") || value === parts[index],
    )
  );
}

function response(value: unknown, status: number, headers: Headers): Response {
  return json(value, status, headers);
}

function safeJsonFields(
  row: Record<string, unknown>,
  fields: string[],
): Record<string, unknown> {
  const next = { ...row };
  for (const field of fields)
    next[field] = parseJson(next[field], field === "tags" ? [] : {});
  return next;
}

function idPart(parts: string[], index: number): string {
  const value = parts[index];
  if (!value || value.length > 200)
    throw new ApiError(
      400,
      "INVALID_ID",
      "The requested identifier is invalid.",
    );
  return value;
}

async function createVerificationToken(
  ownerId: string,
  purpose: "verify_email" | "change_email",
  pendingEmail?: string,
): Promise<string> {
  const db = await database();
  const token = `${newId()}${newId()}`;
  const timestamp = now();
  await db.batch([
    db
      .prepare(
        "UPDATE auth_tokens SET consumed_at=? WHERE owner_id=? AND purpose=? AND consumed_at IS NULL",
      )
      .bind(timestamp, ownerId, purpose),
    db
      .prepare(
        "INSERT INTO auth_tokens(id,owner_id,purpose,token_hash,pending_email,expires_at,created_at) VALUES(?,?,?,?,?,?,?)",
      )
      .bind(
        newId(),
        ownerId,
        purpose,
        await hashToken(token),
        pendingEmail ?? null,
        new Date(Date.now() + 30 * 60_000).toISOString(),
        timestamp,
      ),
  ]);
  return token;
}

async function sendVerification(
  email: string,
  displayName: string,
  token: string,
  request: Request,
  change = false,
): Promise<boolean> {
  const origin = bindings().PUBLIC_APP_URL ?? new URL(request.url).origin;
  const url = `${origin}/verify?token=${encodeURIComponent(token)}`;
  return sendEmail({
    to: email,
    subject: change
      ? "Confirm your new Spark Squad email"
      : "Verify your Spark Squad account",
    html: `<p>Hello ${displayName.replace(/[<>&"]/g, "")},</p><p><a href="${url}">${change ? "Confirm this email address" : "Verify your email"}</a>. This secure link expires in 30 minutes.</p>`,
  });
}

async function notification(
  ownerId: string,
  category: string,
  title: string,
  body: string,
  payload: unknown = {},
): Promise<void> {
  const db = await database();
  await run(
    db,
    "INSERT INTO notifications(id,owner_id,category,title,body,payload,created_at) VALUES(?,?,?,?,?,?,?)",
    [newId(), ownerId, category, title, body, JSON.stringify(payload), now()],
  );
}

function featureResponse(session: Session) {
  return {
    current: session.plan,
    features: PLAN_FEATURES[session.plan],
    catalog: PLAN_CATALOG,
  };
}

export async function handlePlatform(
  request: Request,
  parts: string[],
): Promise<Response> {
  const db = await database();
  const method = request.method.toUpperCase();
  const headers = new Headers();
  const url = new URL(request.url);

  if (method === "GET" && matches(parts, "public", "config")) {
    const ownerExists = await first(
      db,
      "SELECT 1 AS found FROM users WHERE normalized_email=? AND deleted_at IS NULL",
      [OWNER_ADMIN_EMAIL],
    );
    return response(
      {
        plans: PLAN_CATALOG,
        googleClientId: bindings().GOOGLE_CLIENT_ID ?? null,
        turnstileSiteKey: bindings().TURNSTILE_SITE_KEY ?? null,
        siteAuthEnabled: false,
        nativeAuthEnabled: true,
        ownerSetupEnabled: Boolean(bindings().OWNER_SETUP_CODE && !ownerExists),
      },
      200,
      headers,
    );
  }

  if (method === "GET" && matches(parts, "auth", "session")) {
    return response(
      authPayload(await resolveSession(request, headers)),
      200,
      headers,
    );
  }

  if (method === "POST" && matches(parts, "auth", "register")) {
    await rateLimit(request, "register", 5, 15 * 60_000);
    const body = await bodyJson(request);
    await verifyTurnstile(body.turnstileToken, request);
    const email = emailValue(body.email);
    const displayName = textValue(body.displayName, "Display name", 2, 80);
    const password = textValue(body.password, "Password", 10, 200);
    const isOwnerRegistration = email === OWNER_ADMIN_EMAIL;
    if (isOwnerRegistration) {
      const expectedCode = bindings().OWNER_SETUP_CODE;
      const suppliedCode =
        typeof body.ownerSetupCode === "string" ? body.ownerSetupCode.trim() : "";
      if (
        !expectedCode ||
        !suppliedCode ||
        !(await secureTokenEquals(suppliedCode, expectedCode))
      )
        throw new ApiError(
          403,
          "OWNER_SETUP_REQUIRED",
          "The permanent owner account requires its private setup code.",
        );
    }
    if (
      await first(
        db,
        "SELECT 1 AS found FROM users WHERE normalized_email=? AND deleted_at IS NULL",
        [email],
      )
    )
      throw new ApiError(
        409,
        "EMAIL_IN_USE",
        "An account already uses this email.",
      );
    const blocked = await first<{ blocked: number; reason: string | null }>(
      db,
      "SELECT blocked,reason FROM access_control WHERE normalized_email=?",
      [email],
    );
    if (blocked?.blocked)
      throw new ApiError(
        403,
        "ACCOUNT_BLOCKED",
        blocked.reason || "This account is blocked.",
      );
    const uid = newId();
    const timestamp = now();
    await run(
      db,
      `INSERT INTO users(uid,email,normalized_email,password_hash,display_name,provider,provider_ids,email_verified,created_at,updated_at)
      VALUES(?,?,?,?,?,'password','["password"]',?,?,?)`,
      [
        uid,
        email,
        email,
        await hashPassword(password),
        displayName,
        isOwnerRegistration ? 1 : 0,
        timestamp,
        timestamp,
      ],
    );
    await startNativeSession(request, uid, "password", headers);
    await audit(request, uid, "account_registered", "user", uid);
    return response(
      {
        ok: true,
        verificationRequired: false,
        localAccount: true,
      },
      201,
      headers,
    );
  }

  if (method === "POST" && matches(parts, "auth", "login")) {
    await rateLimit(request, "login", 10, 15 * 60_000);
    const body = await bodyJson(request);
    await verifyTurnstile(body.turnstileToken, request);
    const email = emailValue(body.email);
    const password = textValue(body.password, "Password", 1, 200);
    const user = await first<UserRecord>(
      db,
      "SELECT * FROM users WHERE normalized_email=? AND deleted_at IS NULL",
      [email],
    );
    const blocked = await first<{ blocked: number; reason: string | null }>(
      db,
      "SELECT blocked,reason FROM access_control WHERE normalized_email=?",
      [email],
    );
    if (blocked?.blocked)
      throw new ApiError(
        403,
        "ACCOUNT_BLOCKED",
        blocked.reason || "This account is blocked.",
      );
    if (
      !user?.password_hash ||
      !(await verifyPassword(password, user.password_hash))
    ) {
      await run(
        db,
        "INSERT INTO network_access_logs(owner_id,event_type,success,details,occurred_at) VALUES(?,'login_failed',0,?,?)",
        [user?.uid ?? null, JSON.stringify({ normalizedEmail: email }), now()],
      );
      throw new ApiError(
        401,
        "INVALID_CREDENTIALS",
        "The email or password is incorrect.",
      );
    }
    await run(db, "UPDATE users SET last_login_at=?,updated_at=? WHERE uid=?", [
      now(),
      now(),
      user.uid,
    ]);
    await startNativeSession(request, user.uid, "password", headers);
    return response({ ok: true }, 200, headers);
  }

  if (method === "POST" && matches(parts, "auth", "google")) {
    await rateLimit(request, "google", 10, 15 * 60_000);
    const clientId = bindings().GOOGLE_CLIENT_ID;
    if (!clientId)
      throw new ApiError(
        503,
        "GOOGLE_NOT_CONFIGURED",
        "Google sign-in is not configured yet.",
      );
    const body = await bodyJson(request);
    await verifyTurnstile(body.turnstileToken, request);
    const credential = textValue(
      body.credential,
      "Google credential",
      20,
      10_000,
    );
    const verification = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
    );
    if (!verification.ok)
      throw new ApiError(
        401,
        "GOOGLE_IDENTITY_INVALID",
        "Google could not verify this sign-in.",
      );
    const profile = (await verification.json()) as {
      aud?: string;
      email?: string;
      email_verified?: string;
      sub?: string;
      name?: string;
      picture?: string;
    };
    if (
      profile.aud !== clientId ||
      profile.email_verified !== "true" ||
      !profile.email ||
      !profile.sub
    )
      throw new ApiError(
        401,
        "GOOGLE_IDENTITY_INVALID",
        "Google did not provide a verified identity.",
      );
    const email = normalizeEmail(profile.email);
    const block = await first<{ blocked: number; reason: string | null }>(
      db,
      "SELECT blocked,reason FROM access_control WHERE normalized_email=?",
      [email],
    );
    if (block?.blocked)
      throw new ApiError(
        403,
        "ACCOUNT_BLOCKED",
        block.reason || "This account is blocked.",
      );
    let user = await first<UserRecord>(
      db,
      "SELECT * FROM users WHERE normalized_email=? AND deleted_at IS NULL",
      [email],
    );
    const timestamp = now();
    if (!user) {
      const uid = newId();
      await run(
        db,
        `INSERT INTO users(uid,email,normalized_email,google_subject,display_name,avatar_url,provider,provider_ids,email_verified,created_at,updated_at,last_login_at)
        VALUES(?,?,?,?,?,?,'google','["google"]',1,?,?,?)`,
        [
          uid,
          email,
          email,
          profile.sub,
          profile.name?.slice(0, 80) || email.split("@")[0],
          profile.picture ?? null,
          timestamp,
          timestamp,
          timestamp,
        ],
      );
      user = await first<UserRecord>(db, "SELECT * FROM users WHERE uid=?", [
        uid,
      ]);
    } else {
      await run(
        db,
        "UPDATE users SET google_subject=?,email_verified=1,provider_ids=?,avatar_url=COALESCE(avatar_url,?),updated_at=?,last_login_at=? WHERE uid=?",
        [
          profile.sub,
          JSON.stringify([
            ...new Set([
              ...parseJson<string[]>(
                (user as unknown as { provider_ids?: string }).provider_ids,
                [],
              ),
              "google",
            ]),
          ]),
          profile.picture ?? null,
          timestamp,
          timestamp,
          user.uid,
        ],
      );
    }
    if (!user)
      throw new ApiError(
        500,
        "ACCOUNT_CREATE_FAILED",
        "The account could not be created.",
      );
    await run(
      db,
      `INSERT INTO email_directory(normalized_email,owner_id,display_name,avatar_url,updated_at)
      SELECT normalized_email,uid,display_name,avatar_url FROM users WHERE uid=?
      ON CONFLICT(normalized_email) DO UPDATE SET owner_id=excluded.owner_id,display_name=excluded.display_name,avatar_url=excluded.avatar_url,updated_at=excluded.updated_at`,
      [user.uid],
    );
    await startNativeSession(request, user.uid, "google", headers);
    return response({ ok: true }, 200, headers);
  }

  if (method === "POST" && matches(parts, "auth", "resend-verification")) {
    await rateLimit(request, "verification", 4, 15 * 60_000);
    const session = await requireSession(request, headers).catch(
      async (error) => {
        if (
          error instanceof ApiError &&
          error.code === "EMAIL_VERIFICATION_REQUIRED"
        ) {
          const unresolved = await resolveSession(request, headers);
          if (unresolved) return unresolved;
        }
        throw error;
      },
    );
    if (session.emailVerified) return response({ ok: true }, 200, headers);
    const token = await createVerificationToken(session.uid, "verify_email");
    if (
      !(await sendVerification(
        session.email,
        session.displayName,
        token,
        request,
      ))
    )
      throw new ApiError(
        503,
        "EMAIL_DELIVERY_FAILED",
        "The verification email could not be delivered.",
      );
    return response({ ok: true }, 200, headers);
  }

  if (method === "POST" && matches(parts, "auth", "confirm-verification")) {
    await rateLimit(request, "confirm", 10, 15 * 60_000);
    const body = await bodyJson(request);
    const token = textValue(body.token, "Verification token", 20, 200);
    const record = await first<{
      id: string;
      owner_id: string;
      purpose: string;
      pending_email: string | null;
    }>(
      db,
      "SELECT id,owner_id,purpose,pending_email FROM auth_tokens WHERE token_hash=? AND consumed_at IS NULL AND expires_at>?",
      [await hashToken(token), now()],
    );
    if (!record)
      throw new ApiError(
        400,
        "TOKEN_INVALID",
        "This verification link is invalid or expired.",
      );
    const timestamp = now();
    if (record.purpose === "verify_email") {
      await db.batch([
        db
          .prepare("UPDATE auth_tokens SET consumed_at=? WHERE id=?")
          .bind(timestamp, record.id),
        db
          .prepare("UPDATE users SET email_verified=1,updated_at=? WHERE uid=?")
          .bind(timestamp, record.owner_id),
        db
          .prepare(
            `INSERT INTO email_directory(normalized_email,owner_id,display_name,avatar_url,updated_at)
          SELECT normalized_email,uid,display_name,avatar_url,? FROM users WHERE uid=?
          ON CONFLICT(normalized_email) DO UPDATE SET owner_id=excluded.owner_id,display_name=excluded.display_name,avatar_url=excluded.avatar_url,updated_at=excluded.updated_at`,
          )
          .bind(timestamp, record.owner_id),
      ]);
      await activity(
        record.owner_id,
        "email_verified",
        "account",
        record.owner_id,
        "Email address verified",
      );
    } else if (record.purpose === "change_email" && record.pending_email) {
      const current = await first<{ normalized_email: string }>(
        db,
        "SELECT normalized_email FROM users WHERE uid=?",
        [record.owner_id],
      );
      if (!current)
        throw new ApiError(
          404,
          "ACCOUNT_NOT_FOUND",
          "The account no longer exists.",
        );
      if (current.normalized_email === OWNER_ADMIN_EMAIL)
        throw new ApiError(
          403,
          "OWNER_PROTECTED",
          "The permanent owner email cannot be changed.",
        );
      if (
        await first(
          db,
          "SELECT 1 AS found FROM users WHERE normalized_email=? AND uid<>? AND deleted_at IS NULL",
          [record.pending_email, record.owner_id],
        )
      )
        throw new ApiError(
          409,
          "EMAIL_IN_USE",
          "Another account now uses this email.",
        );
      await db.batch([
        db
          .prepare("DELETE FROM email_directory WHERE owner_id=?")
          .bind(record.owner_id),
        db
          .prepare(
            "UPDATE users SET email=?,normalized_email=?,email_verified=1,google_subject=NULL,provider='password',provider_ids='[\"password\"]',updated_at=? WHERE uid=?",
          )
          .bind(
            record.pending_email,
            record.pending_email,
            timestamp,
            record.owner_id,
          ),
        db
          .prepare("UPDATE auth_tokens SET consumed_at=? WHERE id=?")
          .bind(timestamp, record.id),
        db
          .prepare(
            "UPDATE login_sessions SET ended_at=? WHERE owner_id=? AND ended_at IS NULL",
          )
          .bind(timestamp, record.owner_id),
      ]);
      await run(
        db,
        `INSERT INTO email_directory(normalized_email,owner_id,display_name,avatar_url,updated_at)
        SELECT normalized_email,uid,display_name,avatar_url,? FROM users WHERE uid=?`,
        [timestamp, record.owner_id],
      );
      await activity(
        record.owner_id,
        "email_changed",
        "account",
        record.owner_id,
        "Verified email address changed",
      );
    } else
      throw new ApiError(
        400,
        "TOKEN_INVALID",
        "This verification link cannot be used here.",
      );
    return response({ ok: true }, 200, headers);
  }

  if (method === "POST" && matches(parts, "auth", "logout")) {
    const session = await resolveSession(request, headers);
    if (session) await endSession(session);
    clearSessionCookie(headers);
    return response(
      {
        ok: true,
        provider: session?.provider ?? null,
        redirect: null,
      },
      200,
      headers,
    );
  }

  const session = await requireSession(request, headers);

  if (method === "GET" && matches(parts, "account")) {
    const account = await first<Record<string, unknown>>(
      db,
      `SELECT u.uid,u.email,u.display_name,u.phone,u.country_code,u.occupation,u.organization,u.avatar_url,u.provider,u.provider_ids,
      u.email_verified,u.profile_complete,u.created_at,u.last_login_at,
      (SELECT count(*) FROM saved_records r WHERE r.owner_id=u.uid) AS project_count,
      (SELECT count(*) FROM activity_history a WHERE a.owner_id=u.uid) AS activity_count
      FROM users u WHERE u.uid=?`,
      [session.uid],
    );
    if (!account)
      throw new ApiError(
        404,
        "ACCOUNT_NOT_FOUND",
        "The account no longer exists.",
      );
    return response(
      {
        ...account,
        provider_ids: parseJson(account.provider_ids, []),
        email_verified: Boolean(account.email_verified),
        profile_complete: Boolean(account.profile_complete),
        role: publicRole(session.role),
        internalRole: session.role,
        plan: session.plan,
        features: PLAN_FEATURES[session.plan],
      },
      200,
      headers,
    );
  }

  if (method === "PATCH" && matches(parts, "account", "profile")) {
    const body = await bodyJson(request);
    const displayName = textValue(body.displayName, "Display name", 2, 80);
    const countryCode = textValue(
      body.countryCode,
      "Country",
      2,
      2,
    ).toUpperCase();
    if (!/^[A-Z]{2}$/.test(countryCode))
      throw new ApiError(400, "INVALID_COUNTRY", "Choose a valid ISO country.");
    const occupation =
      typeof body.occupation === "string"
        ? body.occupation.trim().toLowerCase()
        : "other";
    if (!ALLOWED_OCCUPATIONS.has(occupation))
      throw new ApiError(
        400,
        "INVALID_OCCUPATION",
        "Choose a valid occupation.",
      );
    const phone =
      typeof body.phone === "string"
        ? body.phone.trim().slice(0, 40) || null
        : null;
    const organization =
      typeof body.organization === "string"
        ? body.organization.trim().slice(0, 120) || null
        : null;
    const timestamp = now();
    await db.batch([
      db
        .prepare(
          "UPDATE users SET display_name=?,phone=?,country_code=?,occupation=?,organization=?,profile_complete=1,updated_at=? WHERE uid=?",
        )
        .bind(
          displayName,
          phone,
          countryCode,
          occupation,
          organization,
          timestamp,
          session.uid,
        ),
      db
        .prepare(
          "UPDATE email_directory SET display_name=?,updated_at=? WHERE owner_id=?",
        )
        .bind(displayName, timestamp, session.uid),
    ]);
    await activity(
      session.uid,
      "profile_updated",
      "account",
      session.uid,
      "Profile updated",
    );
    return response({ ok: true }, 200, headers);
  }

  if (method === "POST" && matches(parts, "account", "set-password")) {
    await rateLimit(request, "set-password", 5, 15 * 60_000, session.uid);
    const body = await bodyJson(request);
    const password = textValue(body.password, "Password", 10, 200);
    await run(
      db,
      "UPDATE users SET password_hash=?,provider_ids=CASE WHEN instr(provider_ids,'password')=0 THEN '[\"password\"]' ELSE provider_ids END,updated_at=? WHERE uid=?",
      [await hashPassword(password), now(), session.uid],
    );
    await audit(request, session.uid, "password_set", "user", session.uid);
    return response({ ok: true }, 200, headers);
  }

  if (
    method === "POST" &&
    matches(parts, "account", "email-change", "request")
  ) {
    await rateLimit(request, "email-change", 4, 30 * 60_000, session.uid);
    if (session.normalizedEmail === OWNER_ADMIN_EMAIL)
      throw new ApiError(
        403,
        "OWNER_PROTECTED",
        "The permanent owner email cannot be changed.",
      );
    if (!bindings().RESEND_API_KEY || !bindings().EMAIL_FROM)
      throw new ApiError(
        503,
        "EMAIL_NOT_CONFIGURED",
        "Email changes require the email-delivery integration.",
      );
    const body = await bodyJson(request);
    const newEmail = emailValue(body.newEmail);
    if (newEmail === session.normalizedEmail)
      throw new ApiError(
        400,
        "EMAIL_UNCHANGED",
        "Enter a different email address.",
      );
    if (
      await first(
        db,
        "SELECT 1 AS found FROM users WHERE normalized_email=? AND deleted_at IS NULL",
        [newEmail],
      )
    )
      throw new ApiError(
        409,
        "EMAIL_IN_USE",
        "Another account already uses this email.",
      );
    const user = await first<UserRecord>(
      db,
      "SELECT * FROM users WHERE uid=?",
      [session.uid],
    );
    if (!user?.password_hash)
      throw new ApiError(
        409,
        "PASSWORD_REQUIRED",
        "Create a password before transferring this account to a new email.",
      );
    const password = textValue(body.password, "Current password", 1, 200);
    if (!(await verifyPassword(password, user.password_hash)))
      throw new ApiError(
        401,
        "REAUTH_REQUIRED",
        "The current password is incorrect.",
      );
    const token = await createVerificationToken(
      session.uid,
      "change_email",
      newEmail,
    );
    if (
      !(await sendVerification(
        newEmail,
        session.displayName,
        token,
        request,
        true,
      ))
    )
      throw new ApiError(
        503,
        "EMAIL_DELIVERY_FAILED",
        "The confirmation email could not be delivered.",
      );
    return response({ ok: true, pendingEmail: newEmail }, 200, headers);
  }

  if (
    method === "POST" &&
    matches(parts, "account", "email-change", "confirm")
  ) {
    const body = await bodyJson(request);
    const forwarded = new Request(
      new URL("/api/platform/auth/confirm-verification", request.url),
      {
        method: "POST",
        headers: request.headers,
        body: JSON.stringify({ token: body.token }),
      },
    );
    return handlePlatform(forwarded, ["auth", "confirm-verification"]);
  }

  if (method === "DELETE" && matches(parts, "account")) {
    await rateLimit(request, "delete-account", 3, 60 * 60_000, session.uid);
    if (session.normalizedEmail === OWNER_ADMIN_EMAIL)
      throw new ApiError(
        403,
        "OWNER_PROTECTED",
        "The permanent owner account cannot be deleted.",
      );
    const body = await bodyJson(request);
    const user = await first<UserRecord>(
      db,
      "SELECT * FROM users WHERE uid=?",
      [session.uid],
    );
    if (!user)
      throw new ApiError(
        404,
        "ACCOUNT_NOT_FOUND",
        "The account no longer exists.",
      );
    if (user.password_hash) {
      const password = textValue(body.password, "Password", 1, 200);
      if (!(await verifyPassword(password, user.password_hash)))
        throw new ApiError(
          401,
          "REAUTH_REQUIRED",
          "Confirm your password to delete this account.",
        );
    } else if (
      normalizeEmail(String(body.confirmation ?? "")) !==
      session.normalizedEmail
    )
      throw new ApiError(
        400,
        "CONFIRMATION_REQUIRED",
        "Type your verified email to confirm account deletion.",
      );
    const objects = await all<{ object_key: string }>(
      db,
      `SELECT object_key FROM support_attachments WHERE owner_id=? UNION ALL
      SELECT processed_map_key FROM simulation_runs WHERE owner_id=? AND processed_map_key IS NOT NULL UNION ALL
      SELECT mask_key FROM simulation_runs WHERE owner_id=? AND mask_key IS NOT NULL UNION ALL
      SELECT result_key FROM simulation_runs WHERE owner_id=? AND result_key IS NOT NULL`,
      [session.uid, session.uid, session.uid, session.uid],
    );
    await audit(request, session.uid, "account_deleted", "user", session.uid);
    await run(db, "DELETE FROM users WHERE uid=?", [session.uid]);
    await Promise.allSettled(
      objects.map(({ object_key }) => bindings().FILES.delete(object_key)),
    );
    clearSessionCookie(headers);
    return response({ ok: true }, 200, headers);
  }

  if (method === "GET" && matches(parts, "plans"))
    return response(featureResponse(session), 200, headers);

  if (method === "POST" && matches(parts, "plans", "redeem")) {
    await rateLimit(request, "redeem", 10, 15 * 60_000, session.uid);
    const body = await bodyJson(request);
    const code = textValue(body.code, "Invitation code", 4, 120).toUpperCase();
    const invitation = await first<{
      code: string;
      plan: "basic" | "pro";
      active: number;
      max_redemptions: number;
      expires_at: string | null;
    }>(db, "SELECT * FROM subscription_invitations WHERE code=?", [code]);
    if (!invitation)
      throw new ApiError(
        404,
        "INVITATION_INVALID",
        "That invitation code does not exist.",
      );
    if (!invitation.active)
      throw new ApiError(
        409,
        "INVITATION_DISABLED",
        "That invitation is disabled.",
      );
    if (invitation.expires_at && invitation.expires_at <= now())
      throw new ApiError(
        409,
        "INVITATION_EXPIRED",
        "That invitation has expired.",
      );
    if (
      await first(
        db,
        "SELECT 1 AS found FROM subscription_invitation_redemptions WHERE code=? AND user_id=?",
        [code, session.uid],
      )
    )
      throw new ApiError(
        409,
        "ALREADY_REDEEMED",
        "You already redeemed this invitation.",
      );
    const count = await first<{ count: number }>(
      db,
      "SELECT count(*) AS count FROM subscription_invitation_redemptions WHERE code=?",
      [code],
    );
    if ((count?.count ?? 0) >= invitation.max_redemptions)
      throw new ApiError(
        409,
        "INVITATION_EXHAUSTED",
        "That invitation has reached its user limit.",
      );
    await run(
      db,
      `INSERT INTO subscription_invitation_redemptions(code,user_id,plan,redeemed_at)
      SELECT code,?,?,? FROM subscription_invitations WHERE code=? AND active=1
      AND (expires_at IS NULL OR expires_at>?)
      AND (SELECT count(*) FROM subscription_invitation_redemptions WHERE code=?) < max_redemptions`,
      [session.uid, invitation.plan, now(), code, now(), code],
    );
    if (
      !(await first(
        db,
        "SELECT 1 AS found FROM subscription_invitation_redemptions WHERE code=? AND user_id=?",
        [code, session.uid],
      ))
    )
      throw new ApiError(
        409,
        "INVITATION_EXHAUSTED",
        "That invitation was redeemed by someone else at the same time. Try another code.",
      );
    await activity(
      session.uid,
      "invitation_redeemed",
      "subscription",
      code,
      `Redeemed ${invitation.plan} access`,
    );
    return response({ ok: true, plan: invitation.plan }, 200, headers);
  }

  if (method === "GET" && matches(parts, "saves")) {
    requirePlan(session, "basic");
    const rows = await all<Record<string, unknown>>(
      db,
      "SELECT id,name,record_type,schema_version,input_snapshot,output_snapshot,notes,tags,created_at,updated_at FROM saved_records WHERE owner_id=? ORDER BY updated_at DESC LIMIT ?",
      [session.uid, pageLimit(url, 50, 100)],
    );
    return response(
      rows.map((row) =>
        safeJsonFields(row, ["input_snapshot", "output_snapshot", "tags"]),
      ),
      200,
      headers,
    );
  }

  if (method === "POST" && matches(parts, "saves")) {
    requirePlan(session, "basic");
    const body = await bodyJson(request);
    const serialized = JSON.stringify({
      input: body.inputSnapshot ?? {},
      output: body.outputSnapshot ?? {},
    });
    if (new TextEncoder().encode(serialized).byteLength > MAX_RECORD_BYTES)
      throw new ApiError(
        413,
        "RECORD_TOO_LARGE",
        "This record is too large to save.",
      );
    const id = newId();
    const timestamp = now();
    await db.batch([
      db
        .prepare(
          "INSERT INTO saved_records(id,owner_id,name,record_type,schema_version,input_snapshot,output_snapshot,notes,tags,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        )
        .bind(
          id,
          session.uid,
          textValue(body.name, "Name", 1, 120),
          typeof body.recordType === "string"
            ? body.recordType.slice(0, 80)
            : "simulation",
          1,
          JSON.stringify(body.inputSnapshot ?? {}),
          JSON.stringify(body.outputSnapshot ?? {}),
          typeof body.notes === "string" ? body.notes.slice(0, 2000) : null,
          JSON.stringify(
            Array.isArray(body.tags) ? body.tags.slice(0, 20).map(String) : [],
          ),
          timestamp,
          timestamp,
        ),
      db
        .prepare(
          "INSERT INTO activity_history(owner_id,action,entity_type,entity_id,summary,metadata,created_at) VALUES(?,'record_saved','saved_record',?,'Saved simulation record','{}',?)",
        )
        .bind(session.uid, id, timestamp),
    ]);
    return response({ id }, 201, headers);
  }

  if (matches(parts, "saves", ":id")) {
    requirePlan(session, "basic");
    const id = idPart(parts, 1);
    if (method === "PATCH") {
      const body = await bodyJson(request);
      const found = await first(
        db,
        "SELECT 1 AS found FROM saved_records WHERE id=? AND owner_id=?",
        [id, session.uid],
      );
      if (!found)
        throw new ApiError(404, "NOT_FOUND", "Saved record not found.");
      await run(
        db,
        "UPDATE saved_records SET name=?,notes=?,tags=?,updated_at=? WHERE id=? AND owner_id=?",
        [
          textValue(body.name, "Name", 1, 120),
          typeof body.notes === "string" ? body.notes.slice(0, 2000) : null,
          JSON.stringify(
            Array.isArray(body.tags) ? body.tags.slice(0, 20).map(String) : [],
          ),
          now(),
          id,
          session.uid,
        ],
      );
      return response({ ok: true }, 200, headers);
    }
    if (method === "DELETE") {
      const found = await first(
        db,
        "SELECT 1 AS found FROM saved_records WHERE id=? AND owner_id=?",
        [id, session.uid],
      );
      if (!found)
        throw new ApiError(404, "NOT_FOUND", "Saved record not found.");
      await run(db, "DELETE FROM saved_records WHERE id=? AND owner_id=?", [
        id,
        session.uid,
      ]);
      await activity(
        session.uid,
        "record_deleted",
        "saved_record",
        id,
        "Deleted saved record",
      );
      return response({ ok: true }, 200, headers);
    }
  }

  if (method === "GET" && matches(parts, "activity")) {
    requirePlan(session, "basic");
    const rows = await all<Record<string, unknown>>(
      db,
      "SELECT id,action,entity_type,entity_id,summary,metadata,created_at FROM activity_history WHERE owner_id=? ORDER BY created_at DESC LIMIT ?",
      [session.uid, pageLimit(url, 50, 100)],
    );
    return response(
      rows.map((row) => safeJsonFields(row, ["metadata"])),
      200,
      headers,
    );
  }

  if (method === "GET" && matches(parts, "directory")) {
    requirePlan(session, "pro");
    const email = emailValue(url.searchParams.get("email"));
    const found = await first(
      db,
      "SELECT owner_id,display_name,avatar_url FROM email_directory WHERE normalized_email=? AND owner_id<>? AND searchable=1",
      [email, session.uid],
    );
    return response(found, 200, headers);
  }

  if (method === "POST" && matches(parts, "friends", "requests")) {
    requirePlan(session, "pro");
    await rateLimit(request, "friend", 15, 60 * 60_000, session.uid);
    const body = await bodyJson(request);
    const email = emailValue(body.email);
    const target = await first<{ owner_id: string; display_name: string }>(
      db,
      "SELECT owner_id,display_name FROM email_directory WHERE normalized_email=? AND searchable=1",
      [email],
    );
    if (!target || target.owner_id === session.uid)
      throw new ApiError(
        404,
        "USER_NOT_FOUND",
        "No verified user was found for that exact email.",
      );
    const [a, b] = [session.uid, target.owner_id].sort();
    if (
      await first(
        db,
        "SELECT 1 AS found FROM friendships WHERE user_a=? AND user_b=?",
        [a, b],
      )
    )
      throw new ApiError(409, "ALREADY_FRIENDS", "You are already connected.");
    const id = newId();
    const timestamp = now();
    await db
      .batch([
        db
          .prepare(
            "INSERT INTO friend_requests(id,sender_id,recipient_id,pair_key,created_at) VALUES(?,?,?,?,?)",
          )
          .bind(
            id,
            session.uid,
            target.owner_id,
            pairKey(session.uid, target.owner_id),
            timestamp,
          ),
        db
          .prepare(
            "INSERT INTO notifications(id,owner_id,category,title,body,payload,created_at) VALUES(?,?,?,?,?,?,?)",
          )
          .bind(
            newId(),
            target.owner_id,
            "friend_request",
            "New friend request",
            `${session.displayName} sent you a friend request.`,
            JSON.stringify({ requestId: id }),
            timestamp,
          ),
      ])
      .catch((error) => {
        throw new ApiError(
          409,
          "REQUEST_EXISTS",
          error instanceof Error && error.message.includes("UNIQUE")
            ? "A friend request is already pending."
            : "The request could not be created.",
        );
      });
    return response({ id }, 201, headers);
  }

  if (method === "GET" && matches(parts, "friends")) {
    requirePlan(session, "pro");
    const friends = await all(
      db,
      `SELECT u.uid,u.display_name,u.email,u.avatar_url,f.created_at FROM friendships f JOIN users u
      ON u.uid=CASE WHEN f.user_a=? THEN f.user_b ELSE f.user_a END WHERE f.user_a=? OR f.user_b=? ORDER BY u.display_name`,
      [session.uid, session.uid, session.uid],
    );
    const requests = await all(
      db,
      `SELECT r.id,r.status,r.created_at,u.uid AS sender_id,u.display_name,u.email,u.avatar_url FROM friend_requests r
      JOIN users u ON u.uid=r.sender_id WHERE r.recipient_id=? AND r.status='pending' ORDER BY r.created_at DESC`,
      [session.uid],
    );
    const outgoing = await all(
      db,
      `SELECT r.id,r.status,r.created_at,u.uid AS recipient_id,u.display_name,u.email,u.avatar_url FROM friend_requests r
      JOIN users u ON u.uid=r.recipient_id WHERE r.sender_id=? AND r.status='pending' ORDER BY r.created_at DESC`,
      [session.uid],
    );
    return response({ friends, requests, outgoing }, 200, headers);
  }

  if (method === "DELETE" && matches(parts, "friends", "requests", ":id")) {
    requirePlan(session, "pro");
    const id = idPart(parts, 2);
    const found = await first(
      db,
      "SELECT 1 AS found FROM friend_requests WHERE id=? AND sender_id=? AND status='pending'",
      [id, session.uid],
    );
    if (!found)
      throw new ApiError(404, "NOT_FOUND", "Pending friend request not found.");
    await run(
      db,
      "UPDATE friend_requests SET status='cancelled',responded_at=? WHERE id=?",
      [now(), id],
    );
    return response({ ok: true }, 200, headers);
  }

  if (
    method === "POST" &&
    matches(parts, "friends", "requests", ":id", "respond")
  ) {
    requirePlan(session, "pro");
    const id = idPart(parts, 2);
    const body = await bodyJson(request);
    const accept = body.accept === true;
    const requestRow = await first<{ sender_id: string }>(
      db,
      "SELECT sender_id FROM friend_requests WHERE id=? AND recipient_id=? AND status='pending'",
      [id, session.uid],
    );
    if (!requestRow)
      throw new ApiError(404, "NOT_FOUND", "Pending friend request not found.");
    const timestamp = now();
    if (!accept) {
      await run(
        db,
        "UPDATE friend_requests SET status='declined',responded_at=? WHERE id=?",
        [timestamp, id],
      );
      return response({ ok: true, conversationId: null }, 200, headers);
    }
    const [a, b] = [session.uid, requestRow.sender_id].sort();
    const directKey = `${a}:${b}`;
    let conversation = await first<{ id: string }>(
      db,
      "SELECT id FROM conversations WHERE direct_key=?",
      [directKey],
    );
    const conversationId = conversation?.id ?? newId();
    await db.batch([
      db
        .prepare(
          "UPDATE friend_requests SET status='accepted',responded_at=? WHERE id=? AND status='pending'",
        )
        .bind(timestamp, id),
      db
        .prepare(
          "INSERT OR IGNORE INTO friendships(user_a,user_b,created_at) VALUES(?,?,?)",
        )
        .bind(a, b, timestamp),
      db
        .prepare(
          "INSERT OR IGNORE INTO conversations(id,kind,created_by,direct_key,created_at,updated_at) VALUES(?,'direct',?,?,?,?)",
        )
        .bind(conversationId, session.uid, directKey, timestamp, timestamp),
      db
        .prepare(
          "INSERT OR IGNORE INTO conversation_members(conversation_id,user_id,joined_at) VALUES(?,?,?)",
        )
        .bind(conversationId, session.uid, timestamp),
      db
        .prepare(
          "INSERT OR IGNORE INTO conversation_members(conversation_id,user_id,joined_at) VALUES(?,?,?)",
        )
        .bind(conversationId, requestRow.sender_id, timestamp),
    ]);
    conversation = await first<{ id: string }>(
      db,
      "SELECT id FROM conversations WHERE direct_key=?",
      [directKey],
    );
    return response(
      { ok: true, conversationId: conversation?.id ?? conversationId },
      200,
      headers,
    );
  }

  if (method === "DELETE" && matches(parts, "friends", ":id")) {
    requirePlan(session, "pro");
    const other = idPart(parts, 1);
    const [a, b] = [session.uid, other].sort();
    if (
      !(await first(
        db,
        "SELECT 1 AS found FROM friendships WHERE user_a=? AND user_b=?",
        [a, b],
      ))
    )
      throw new ApiError(404, "NOT_FOUND", "Friendship not found.");
    await run(db, "DELETE FROM friendships WHERE user_a=? AND user_b=?", [
      a,
      b,
    ]);
    return response({ ok: true }, 200, headers);
  }

  if (method === "GET" && matches(parts, "conversations")) {
    requirePlan(session, "pro");
    const rows = await all(
      db,
      `SELECT c.id,c.kind,c.title,c.updated_at,
      (SELECT body FROM conversation_messages m WHERE m.conversation_id=c.id AND m.deleted_at IS NULL ORDER BY m.created_at DESC LIMIT 1) AS last_message,
      (SELECT count(*) FROM conversation_messages m WHERE m.conversation_id=c.id AND m.deleted_at IS NULL AND (cm.last_read_at IS NULL OR m.created_at>cm.last_read_at) AND m.sender_id<>?) AS unread_count
      FROM conversation_members cm JOIN conversations c ON c.id=cm.conversation_id WHERE cm.user_id=? AND cm.left_at IS NULL ORDER BY c.updated_at DESC`,
      [session.uid, session.uid],
    );
    return response(rows, 200, headers);
  }

  if (method === "POST" && matches(parts, "conversations", "groups")) {
    requirePlan(session, "pro");
    await rateLimit(request, "group", 10, 60 * 60_000, session.uid);
    const body = await bodyJson(request);
    const title = textValue(body.title, "Group title", 2, 100);
    const members = Array.isArray(body.memberIds)
      ? [...new Set(body.memberIds.map(String))].filter(
          (id) => id !== session.uid,
        )
      : [];
    if (members.length < 1 || members.length >= MAX_GROUP_MEMBERS)
      throw new ApiError(
        400,
        "INVALID_MEMBERS",
        "Choose between 1 and 49 other members.",
      );
    const friendships = await all<{ user_a: string; user_b: string }>(
      db,
      `SELECT user_a,user_b FROM friendships WHERE user_a=? OR user_b=?`,
      [session.uid, session.uid],
    );
    const friendIds = new Set(
      friendships.map((row) =>
        row.user_a === session.uid ? row.user_b : row.user_a,
      ),
    );
    if (members.some((id) => !friendIds.has(id)))
      throw new ApiError(
        403,
        "FRIENDS_ONLY",
        "Groups can include friends only.",
      );
    const id = newId();
    const timestamp = now();
    await db.batch([
      db
        .prepare(
          "INSERT INTO conversations(id,kind,title,created_by,created_at,updated_at) VALUES(?,'group',?,?,?,?)",
        )
        .bind(id, title, session.uid, timestamp, timestamp),
      db
        .prepare(
          "INSERT INTO conversation_members(conversation_id,user_id,member_role,joined_at) VALUES(?,?,'owner',?)",
        )
        .bind(id, session.uid, timestamp),
      ...members.map((member) =>
        db
          .prepare(
            "INSERT INTO conversation_members(conversation_id,user_id,joined_at) VALUES(?,?,?)",
          )
          .bind(id, member, timestamp),
      ),
    ]);
    return response({ id }, 201, headers);
  }

  if (method === "POST" && matches(parts, "conversations", ":id", "members")) {
    requirePlan(session, "pro");
    const conversationId = idPart(parts, 1);
    const body = await bodyJson(request);
    const memberId = textValue(body.userId, "User", 10, 100);
    const owner = await first(
      db,
      `SELECT 1 AS found FROM conversations c JOIN conversation_members cm ON cm.conversation_id=c.id
      WHERE c.id=? AND c.kind='group' AND cm.user_id=? AND cm.member_role='owner' AND cm.left_at IS NULL`,
      [conversationId, session.uid],
    );
    if (!owner)
      throw new ApiError(
        403,
        "PERMISSION_DENIED",
        "Only the group owner can add members.",
      );
    const size = await first<{ count: number }>(
      db,
      "SELECT count(*) AS count FROM conversation_members WHERE conversation_id=? AND left_at IS NULL",
      [conversationId],
    );
    if ((size?.count ?? 0) >= MAX_GROUP_MEMBERS)
      throw new ApiError(400, "GROUP_FULL", "This group is full.");
    const [a, b] = [session.uid, memberId].sort();
    if (
      !(await first(
        db,
        "SELECT 1 AS found FROM friendships WHERE user_a=? AND user_b=?",
        [a, b],
      ))
    )
      throw new ApiError(
        403,
        "FRIENDS_ONLY",
        "Groups can include friends only.",
      );
    await run(
      db,
      `INSERT INTO conversation_members(conversation_id,user_id,joined_at) VALUES(?,?,?)
      ON CONFLICT(conversation_id,user_id) DO UPDATE SET left_at=NULL,joined_at=excluded.joined_at`,
      [conversationId, memberId, now()],
    );
    return response({ ok: true }, 200, headers);
  }

  if (
    method === "DELETE" &&
    matches(parts, "conversations", ":id", "members", ":userId")
  ) {
    requirePlan(session, "pro");
    const conversationId = idPart(parts, 1);
    const memberId = idPart(parts, 3);
    const owner = await first(
      db,
      "SELECT 1 AS found FROM conversation_members WHERE conversation_id=? AND user_id=? AND member_role='owner' AND left_at IS NULL",
      [conversationId, session.uid],
    );
    if (!owner)
      throw new ApiError(
        403,
        "PERMISSION_DENIED",
        "Only the group owner can remove a member.",
      );
    const target = await first(
      db,
      "SELECT 1 AS found FROM conversation_members WHERE conversation_id=? AND user_id=? AND member_role<>'owner' AND left_at IS NULL",
      [conversationId, memberId],
    );
    if (!target)
      throw new ApiError(404, "NOT_FOUND", "Active group member not found.");
    await run(
      db,
      "UPDATE conversation_members SET left_at=? WHERE conversation_id=? AND user_id=?",
      [now(), conversationId, memberId],
    );
    return response({ ok: true }, 200, headers);
  }

  if (method === "POST" && matches(parts, "conversations", ":id", "leave")) {
    requirePlan(session, "pro");
    const id = idPart(parts, 1);
    const membership = await first<{ member_role: string }>(
      db,
      "SELECT member_role FROM conversation_members WHERE conversation_id=? AND user_id=? AND left_at IS NULL",
      [id, session.uid],
    );
    if (!membership)
      throw new ApiError(
        404,
        "NOT_FOUND",
        "Conversation membership not found.",
      );
    if (membership.member_role === "owner")
      throw new ApiError(
        400,
        "CANNOT_LEAVE",
        "The group owner must remove the group or transfer ownership.",
      );
    await run(
      db,
      "UPDATE conversation_members SET left_at=? WHERE conversation_id=? AND user_id=?",
      [now(), id, session.uid],
    );
    return response({ ok: true }, 200, headers);
  }

  if (matches(parts, "conversations", ":id", "messages")) {
    requirePlan(session, "pro");
    const conversationId = idPart(parts, 1);
    if (
      !(await first(
        db,
        "SELECT 1 AS found FROM conversation_members WHERE conversation_id=? AND user_id=? AND left_at IS NULL",
        [conversationId, session.uid],
      ))
    )
      throw new ApiError(
        403,
        "PERMISSION_DENIED",
        "You are not a member of this conversation.",
      );
    if (method === "GET") {
      const rows = await all(
        db,
        `SELECT m.id,m.body,m.attachment_key,m.attachment_name,m.attachment_type,m.attachment_size,m.created_at,m.edited_at,
        u.uid AS sender_id,u.display_name,u.avatar_url FROM conversation_messages m LEFT JOIN users u ON u.uid=m.sender_id
        WHERE m.conversation_id=? AND m.deleted_at IS NULL ORDER BY m.created_at DESC LIMIT ?`,
        [conversationId, pageLimit(url, 100, 500)],
      );
      await run(
        db,
        "UPDATE conversation_members SET last_read_at=? WHERE conversation_id=? AND user_id=?",
        [now(), conversationId, session.uid],
      );
      return response(rows.reverse(), 200, headers);
    }
    if (method === "POST") {
      await rateLimit(request, "message", 60, 60_000, session.uid);
      const body = await bodyJson(request);
      const message = textValue(body.body, "Message", 1, 5000);
      const id = newId();
      const timestamp = now();
      const members = await all<{ user_id: string }>(
        db,
        "SELECT user_id FROM conversation_members WHERE conversation_id=? AND user_id<>? AND left_at IS NULL",
        [conversationId, session.uid],
      );
      await db.batch([
        db
          .prepare(
            "INSERT INTO conversation_messages(id,conversation_id,sender_id,body,created_at) VALUES(?,?,?,?,?)",
          )
          .bind(id, conversationId, session.uid, message, timestamp),
        db
          .prepare("UPDATE conversations SET updated_at=? WHERE id=?")
          .bind(timestamp, conversationId),
        ...members.map((member) =>
          db
            .prepare(
              "INSERT INTO notifications(id,owner_id,category,title,body,payload,created_at) VALUES(?,?,?,?,?,?,?)",
            )
            .bind(
              newId(),
              member.user_id,
              "message",
              session.displayName,
              message.slice(0, 160),
              JSON.stringify({ conversationId, messageId: id }),
              timestamp,
            ),
        ),
      ]);
      return response({ id }, 201, headers);
    }
  }

  if (
    method === "DELETE" &&
    matches(parts, "conversations", ":id", "messages", ":messageId")
  ) {
    requirePlan(session, "pro");
    const conversationId = idPart(parts, 1);
    const messageId = idPart(parts, 3);
    const message = await first<{ attachment_key: string | null }>(
      db,
      "SELECT attachment_key FROM conversation_messages WHERE id=? AND conversation_id=? AND sender_id=? AND deleted_at IS NULL",
      [messageId, conversationId, session.uid],
    );
    if (!message) throw new ApiError(404, "NOT_FOUND", "Message not found.");
    await run(
      db,
      "UPDATE conversation_messages SET deleted_at=?,body='Message deleted' WHERE id=?",
      [now(), messageId],
    );
    if (message.attachment_key)
      await bindings().FILES.delete(message.attachment_key);
    return response({ ok: true }, 200, headers);
  }

  if (method === "POST" && matches(parts, "saves", ":id", "share")) {
    requirePlan(session, "pro");
    const recordId = idPart(parts, 1);
    const body = await bodyJson(request);
    const recipient = emailValue(body.email);
    const target = await first<{ owner_id: string }>(
      db,
      "SELECT owner_id FROM email_directory WHERE normalized_email=?",
      [recipient],
    );
    if (!target)
      throw new ApiError(
        404,
        "USER_NOT_FOUND",
        "No verified user was found for that exact email.",
      );
    if (
      !(await first(
        db,
        "SELECT 1 AS found FROM saved_records WHERE id=? AND owner_id=?",
        [recordId, session.uid],
      ))
    )
      throw new ApiError(404, "NOT_FOUND", "Saved record not found.");
    const timestamp = now();
    await run(
      db,
      `INSERT INTO shared_records(id,record_id,owner_id,recipient_id,permission,created_at) VALUES(?,?,?,?,?,?)
      ON CONFLICT(record_id,recipient_id) DO UPDATE SET permission=excluded.permission,revoked_at=NULL`,
      [
        newId(),
        recordId,
        session.uid,
        target.owner_id,
        body.permission === "copy" ? "copy" : "view",
        timestamp,
      ],
    );
    await notification(
      target.owner_id,
      "shared_record",
      "A simulation was shared with you",
      `${session.displayName} shared a saved simulation.`,
      { recordId },
    );
    return response({ ok: true }, 200, headers);
  }

  if (method === "GET" && matches(parts, "shared")) {
    requirePlan(session, "pro");
    const rows = await all<Record<string, unknown>>(
      db,
      `SELECT sh.id,sh.permission,sh.created_at,r.id AS record_id,r.name,r.record_type,r.input_snapshot,r.output_snapshot,u.display_name AS owner_name
      FROM shared_records sh JOIN saved_records r ON r.id=sh.record_id JOIN users u ON u.uid=sh.owner_id
      WHERE sh.recipient_id=? AND sh.revoked_at IS NULL ORDER BY sh.created_at DESC LIMIT ?`,
      [session.uid, pageLimit(url, 50, 100)],
    );
    return response(
      rows.map((row) =>
        safeJsonFields(row, ["input_snapshot", "output_snapshot"]),
      ),
      200,
      headers,
    );
  }

  if (method === "GET" && matches(parts, "notifications")) {
    const rows = await all<Record<string, unknown>>(
      db,
      "SELECT id,category,title,body,payload,read_at,created_at FROM notifications WHERE owner_id=? ORDER BY created_at DESC LIMIT ?",
      [session.uid, pageLimit(url, 100, 100)],
    );
    return response(
      rows.map((row) => safeJsonFields(row, ["payload"])),
      200,
      headers,
    );
  }

  if (method === "POST" && matches(parts, "notifications", ":id", "read")) {
    await run(
      db,
      "UPDATE notifications SET read_at=? WHERE id=? AND owner_id=?",
      [now(), idPart(parts, 1), session.uid],
    );
    return response({ ok: true }, 200, headers);
  }

  if (method === "GET" && matches(parts, "events")) {
    const rows = await all<Record<string, unknown>>(
      db,
      "SELECT id,category,title,body,payload,created_at FROM notifications WHERE owner_id=? AND read_at IS NULL ORDER BY created_at ASC LIMIT 100",
      [session.uid],
    );
    const text = [
      `event: ready\ndata: ${JSON.stringify({ connected: true })}\n`,
      ...rows.map(
        (row) =>
          `event: platform\ndata: ${JSON.stringify(safeJsonFields(row, ["payload"]))}\n`,
      ),
    ].join("\n");
    headers.set("content-type", "text/event-stream");
    headers.set("cache-control", "no-cache, no-transform");
    return new Response(text, { status: 200, headers });
  }

  if (method === "POST" && matches(parts, "support")) {
    await rateLimit(request, "support", 5, 60 * 60_000, session.uid);
    const body = await bodyJson(request);
    const subject = textValue(body.subject, "Subject", 3, 160);
    const message = textValue(body.message, "Message", 10, 5000);
    const id = newId();
    const timestamp = now();
    await db.batch([
      db
        .prepare(
          "INSERT INTO support_messages(id,owner_id,subject,message,created_at,updated_at) VALUES(?,?,?,?,?,?)",
        )
        .bind(id, session.uid, subject, message, timestamp, timestamp),
      db
        .prepare(
          "INSERT INTO activity_history(owner_id,action,entity_type,entity_id,summary,metadata,created_at) VALUES(?,'support_submitted','support',?,'Support request submitted','{}',?)",
        )
        .bind(session.uid, id, timestamp),
    ]);
    const emailDelivered = await sendEmail({
      to: OWNER_ADMIN_EMAIL,
      subject: `[Spark Squad Support] ${subject}`,
      html: `<p>From ${session.displayName} (${session.email})</p><p>${message.replace(/[<>&]/g, "")}</p>`,
    });
    return response({ id, emailDelivered }, 201, headers);
  }

  if (method === "GET" && matches(parts, "support")) {
    return response(
      await all(
        db,
        "SELECT id,subject,message,status,admin_notes,created_at,updated_at FROM support_messages WHERE owner_id=? ORDER BY created_at DESC LIMIT 100",
        [session.uid],
      ),
      200,
      headers,
    );
  }

  if (method === "POST" && matches(parts, "sessions", "heartbeat")) {
    await run(
      db,
      "UPDATE login_sessions SET last_seen_at=? WHERE id=? AND owner_id=?",
      [now(), session.sessionId, session.uid],
    );
    return response({ ok: true }, 200, headers);
  }

  if (method === "GET" && matches(parts, "sessions"))
    return response(
      {
        approximateLocationNotice:
          "IP-derived locations are approximate and may reflect a VPN or proxy.",
        sessions: (await activeSessionsFor(session.uid)).map((item) => ({
          ...item,
          is_current: item.id === session.sessionId,
        })),
      },
      200,
      headers,
    );

  if (method === "DELETE" && matches(parts, "sessions", ":id")) {
    const id = idPart(parts, 1);
    if (id === session.sessionId)
      throw new ApiError(
        400,
        "CURRENT_SESSION",
        "Use Sign out to end the current session.",
      );
    await run(
      db,
      "UPDATE login_sessions SET ended_at=? WHERE id=? AND owner_id=?",
      [now(), id, session.uid],
    );
    return response({ ok: true }, 200, headers);
  }

  // Administration: authorization is enforced by endpoint, not merely hidden in the interface.
  if (method === "GET" && matches(parts, "admin", "overview")) {
    requireRole(session, ["owner", "admin", "restricted_admin"]);
    const [users, saves, simulations, supportOpen, activeSessions] =
      await Promise.all([
        first<{ count: number }>(
          db,
          "SELECT count(*) AS count FROM users WHERE deleted_at IS NULL",
        ),
        first<{ count: number }>(
          db,
          "SELECT count(*) AS count FROM saved_records",
        ),
        first<{ count: number }>(
          db,
          "SELECT count(*) AS count FROM simulation_runs",
        ),
        first<{ count: number }>(
          db,
          "SELECT count(*) AS count FROM support_messages WHERE status<>'closed'",
        ),
        session.role === "restricted_admin"
          ? Promise.resolve({ count: null })
          : first<{ count: number | null }>(
              db,
              "SELECT count(*) AS count FROM login_sessions WHERE ended_at IS NULL AND last_seen_at>?",
              [new Date(Date.now() - 10 * 60_000).toISOString()],
            ),
      ]);
    return response(
      {
        users: users?.count ?? 0,
        saves: saves?.count ?? 0,
        simulations: simulations?.count ?? 0,
        supportOpen: supportOpen?.count ?? 0,
        activeSessions: activeSessions?.count ?? null,
      },
      200,
      headers,
    );
  }

  if (method === "GET" && matches(parts, "admin", "users")) {
    requireRole(session, ["owner", "admin", "restricted_admin"]);
    const search = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const rows = await all(
      db,
      `SELECT u.uid,u.email,u.display_name,u.country_code,u.occupation,u.organization,u.email_verified,u.profile_complete,u.direct_plan,u.created_at,u.last_login_at,
      CASE WHEN u.normalized_email=? AND u.email_verified=1 THEN 'owner' WHEN a.active=1 THEN a.internal_role ELSE 'user' END AS internal_role,
      CASE WHEN u.normalized_email=? AND u.email_verified=1 THEN 'pro' WHEN u.direct_plan IS NOT NULL THEN u.direct_plan ELSE COALESCE((
        SELECT r.plan FROM subscription_invitation_redemptions r JOIN subscription_invitations i ON i.code=r.code WHERE r.user_id=u.uid AND i.active=1 AND (i.expires_at IS NULL OR i.expires_at>?) ORDER BY CASE r.plan WHEN 'pro' THEN 2 ELSE 1 END DESC LIMIT 1
      ),'free') END AS plan,
      COALESCE(ac.blocked,0) AS blocked,ac.reason AS block_reason,
      (SELECT count(*) FROM saved_records sr WHERE sr.owner_id=u.uid) AS project_count,
      (SELECT count(*) FROM activity_history ah WHERE ah.owner_id=u.uid) AS activity_count
      FROM users u LEFT JOIN administrators a ON a.normalized_email=u.normalized_email LEFT JOIN access_control ac ON ac.normalized_email=u.normalized_email
      WHERE u.deleted_at IS NULL AND (?='' OR u.normalized_email LIKE '%'||?||'%' OR lower(u.display_name) LIKE '%'||?||'%') ORDER BY u.created_at DESC LIMIT ?`,
      [
        OWNER_ADMIN_EMAIL,
        OWNER_ADMIN_EMAIL,
        now(),
        search,
        search,
        search,
        pageLimit(url, 100, 250),
      ],
    );
    return response(
      rows.map((row: any) => ({
        ...row,
        role: publicRole(row.internal_role),
        email_verified: Boolean(row.email_verified),
        profile_complete: Boolean(row.profile_complete),
        blocked: Boolean(row.blocked),
      })),
      200,
      headers,
    );
  }

  if (method === "GET" && matches(parts, "admin", "sessions")) {
    requireRole(session, ["owner", "admin"]);
    return response(
      await all(
        db,
        `SELECT s.id,s.owner_id,u.email,u.display_name,s.provider,s.user_agent,s.ip_address,s.country_code,s.region,s.city,s.latitude,s.longitude,s.started_at,s.last_seen_at,s.ended_at
      FROM login_sessions s JOIN users u ON u.uid=s.owner_id ORDER BY s.started_at DESC LIMIT ?`,
        [pageLimit(url, 200, 500)],
      ),
      200,
      headers,
    );
  }

  if (method === "GET" && matches(parts, "admin", "network")) {
    requireRole(session, ["owner", "admin"]);
    return response(
      {
        notice:
          "Locations are approximate and depend on hosting-network headers.",
        events: await all(
          db,
          `SELECT n.id,n.owner_id,u.email,n.session_id,n.event_type,n.ip_address,n.user_agent,n.country_code,n.region,n.city,n.latitude,n.longitude,n.success,n.details,n.occurred_at
      FROM network_access_logs n LEFT JOIN users u ON u.uid=n.owner_id ORDER BY n.occurred_at DESC LIMIT ?`,
          [pageLimit(url, 250, 1000)],
        ),
      },
      200,
      headers,
    );
  }

  if (method === "GET" && matches(parts, "admin", "invitations")) {
    requireRole(session, ["owner"]);
    return response(
      await all(
        db,
        `SELECT i.code,i.plan,i.label,i.max_redemptions,(SELECT count(*) FROM subscription_invitation_redemptions r WHERE r.code=i.code) AS redemption_count,
      i.active,i.expires_at,i.created_at FROM subscription_invitations i ORDER BY i.created_at DESC`,
      ),
      200,
      headers,
    );
  }

  if (method === "POST" && matches(parts, "admin", "invitations")) {
    requireRole(session, ["owner"]);
    await rateLimit(request, "admin-invitation", 20, 60 * 60_000, session.uid);
    const body = await bodyJson(request);
    const plan: "basic" | "pro" =
      body.plan === "pro"
        ? "pro"
        : body.plan === "basic"
          ? "basic"
          : (() => {
              throw new ApiError(400, "INVALID_PLAN", "Choose Basic or Pro.");
            })();
    const code =
      typeof body.code === "string" && body.code.trim()
        ? textValue(body.code, "Code", 4, 120).toUpperCase()
        : newId().replaceAll("-", "").slice(0, 12).toUpperCase();
    const max = Math.min(Math.max(Number(body.maxRedemptions) || 1, 1), 10_000);
    const timestamp = now();
    await run(
      db,
      "INSERT INTO subscription_invitations(code,plan,label,max_redemptions,expires_at,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
      [
        code,
        plan,
        typeof body.label === "string" ? body.label.slice(0, 120) : null,
        max,
        body.expiresAt ? new Date(String(body.expiresAt)).toISOString() : null,
        session.uid,
        timestamp,
        timestamp,
      ],
    ).catch(() => {
      throw new ApiError(
        409,
        "CODE_EXISTS",
        "That invitation code already exists.",
      );
    });
    await audit(
      request,
      session.uid,
      "invitation_created",
      "invitation",
      code,
      undefined,
      { plan, max },
    );
    return response({ code }, 201, headers);
  }

  if (matches(parts, "admin", "invitations", ":code")) {
    requireRole(session, ["owner"]);
    const code = idPart(parts, 2).toUpperCase();
    if (method === "PATCH") {
      const body = await bodyJson(request);
      const active = body.active === true;
      if (
        !(await first(
          db,
          "SELECT 1 AS found FROM subscription_invitations WHERE code=?",
          [code],
        ))
      )
        throw new ApiError(404, "NOT_FOUND", "Invitation not found.");
      await run(
        db,
        "UPDATE subscription_invitations SET active=?,updated_at=? WHERE code=?",
        [active ? 1 : 0, now(), code],
      );
      await audit(
        request,
        session.uid,
        active ? "invitation_activated" : "invitation_deactivated",
        "invitation",
        code,
      );
      return response({ ok: true }, 200, headers);
    }
    if (method === "DELETE") {
      const invitation = await first<{ active: number }>(
        db,
        "SELECT active FROM subscription_invitations WHERE code=?",
        [code],
      );
      if (!invitation)
        throw new ApiError(404, "NOT_FOUND", "Invitation not found.");
      if (invitation.active)
        throw new ApiError(
          409,
          "INVITATION_ACTIVE",
          "Disable the invitation before deleting it.",
        );
      await audit(
        request,
        session.uid,
        "invitation_deleted",
        "invitation",
        code,
      );
      await run(db, "DELETE FROM subscription_invitations WHERE code=?", [
        code,
      ]);
      return response({ ok: true }, 200, headers);
    }
  }

  if (method === "PATCH" && matches(parts, "admin", "users", ":id", "plan")) {
    requireRole(session, ["owner"]);
    const id = idPart(parts, 2);
    const body = await bodyJson(request);
    const plan: Plan | null =
      body.plan === null
        ? null
        : body.plan === "pro"
          ? "pro"
          : body.plan === "basic"
            ? "basic"
            : (() => {
                throw new ApiError(
                  400,
                  "INVALID_PLAN",
                  "Choose Basic, Pro, or no direct plan.",
                );
              })();
    const target = await first<{
      normalized_email: string;
      direct_plan: string | null;
    }>(db, "SELECT normalized_email,direct_plan FROM users WHERE uid=?", [id]);
    if (!target) throw new ApiError(404, "NOT_FOUND", "User not found.");
    if (target.normalized_email === OWNER_ADMIN_EMAIL && plan !== "pro")
      throw new ApiError(
        403,
        "OWNER_PROTECTED",
        "The permanent owner always has Pro access.",
      );
    await run(db, "UPDATE users SET direct_plan=?,updated_at=? WHERE uid=?", [
      plan,
      now(),
      id,
    ]);
    await audit(
      request,
      session.uid,
      "user_plan_changed",
      "user",
      id,
      { directPlan: target.direct_plan },
      { directPlan: plan },
    );
    return response({ ok: true }, 200, headers);
  }

  if (
    method === "POST" &&
    (matches(parts, "admin", "users", ":id", "block") ||
      matches(parts, "admin", "users", ":id", "unblock"))
  ) {
    requireRole(session, ["owner", "admin", "restricted_admin"]);
    const id = idPart(parts, 2);
    const block = parts[3] === "block";
    const target = await first<{ normalized_email: string }>(
      db,
      "SELECT normalized_email FROM users WHERE uid=?",
      [id],
    );
    if (!target) throw new ApiError(404, "NOT_FOUND", "User not found.");
    if (target.normalized_email === OWNER_ADMIN_EMAIL)
      throw new ApiError(
        403,
        "OWNER_PROTECTED",
        "The permanent owner cannot be blocked.",
      );
    if (block) {
      const body = await bodyJson(request);
      const reason = textValue(body.reason, "Reason", 3, 500);
      const timestamp = now();
      await db.batch([
        db
          .prepare(
            `INSERT INTO access_control(normalized_email,blocked,reason,blocked_by,blocked_at,updated_at) VALUES(?,1,?,?,?,?)
          ON CONFLICT(normalized_email) DO UPDATE SET blocked=1,reason=excluded.reason,blocked_by=excluded.blocked_by,blocked_at=excluded.blocked_at,updated_at=excluded.updated_at`,
          )
          .bind(
            target.normalized_email,
            reason,
            session.uid,
            timestamp,
            timestamp,
          ),
        db
          .prepare(
            "UPDATE login_sessions SET ended_at=? WHERE owner_id=? AND ended_at IS NULL",
          )
          .bind(timestamp, id),
      ]);
      await audit(request, session.uid, "user_blocked", "user", id, undefined, {
        reason,
      });
    } else {
      await run(
        db,
        "UPDATE access_control SET blocked=0,updated_at=? WHERE normalized_email=?",
        [now(), target.normalized_email],
      );
      await audit(request, session.uid, "user_unblocked", "user", id);
    }
    return response({ ok: true }, 200, headers);
  }

  if (method === "DELETE" && matches(parts, "admin", "users", ":id")) {
    requireRole(session, ["owner"]);
    const id = idPart(parts, 2);
    const target = await first<{ normalized_email: string }>(
      db,
      "SELECT normalized_email FROM users WHERE uid=?",
      [id],
    );
    if (!target) throw new ApiError(404, "NOT_FOUND", "User not found.");
    if (target.normalized_email === OWNER_ADMIN_EMAIL)
      throw new ApiError(
        403,
        "OWNER_PROTECTED",
        "The permanent owner cannot be deleted.",
      );
    const body: Record<string, unknown> = await bodyJson(request).catch(
      (): Record<string, unknown> => ({}),
    );
    if (
      normalizeEmail(String(body.confirmation ?? "")) !==
      target.normalized_email
    )
      throw new ApiError(
        400,
        "CONFIRMATION_REQUIRED",
        "Type the target email to confirm permanent deletion.",
      );
    await audit(request, session.uid, "user_deleted", "user", id);
    await run(db, "DELETE FROM users WHERE uid=?", [id]);
    return response({ ok: true }, 200, headers);
  }

  if (method === "GET" && matches(parts, "admin", "administrators")) {
    requireRole(session, ["owner"]);
    return response(
      await all(
        db,
        "SELECT normalized_email AS email,internal_role,active,created_by,updated_by,created_at,updated_at FROM administrators ORDER BY created_at DESC",
      ),
      200,
      headers,
    );
  }

  if (method === "POST" && matches(parts, "admin", "administrators")) {
    requireRole(session, ["owner"]);
    const body = await bodyJson(request);
    const email = emailValue(body.email);
    if (email === OWNER_ADMIN_EMAIL)
      throw new ApiError(
        400,
        "OWNER_DERIVED",
        "Owner access is derived and cannot be assigned.",
      );
    const target = await first<{ email_verified: number }>(
      db,
      "SELECT email_verified FROM users WHERE normalized_email=? AND deleted_at IS NULL",
      [email],
    );
    if (!target?.email_verified)
      throw new ApiError(
        404,
        "VERIFIED_USER_REQUIRED",
        "A verified user account must exist before administrator access is granted.",
      );
    const role =
      body.role === "restricted_admin" ? "restricted_admin" : "admin";
    const timestamp = now();
    await run(
      db,
      `INSERT INTO administrators(normalized_email,internal_role,active,created_by,updated_by,created_at,updated_at) VALUES(?,?,1,?,?,?,?,?)
      ON CONFLICT(normalized_email) DO UPDATE SET internal_role=excluded.internal_role,active=1,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,
      [email, role, session.uid, session.uid, timestamp, timestamp],
    );
    await audit(
      request,
      session.uid,
      "administrator_assigned",
      "administrator",
      email,
      undefined,
      { role },
    );
    return response({ ok: true }, 200, headers);
  }

  if (
    method === "DELETE" &&
    matches(parts, "admin", "administrators", ":email")
  ) {
    requireRole(session, ["owner"]);
    const email = emailValue(decodeURIComponent(idPart(parts, 2)));
    if (email === OWNER_ADMIN_EMAIL)
      throw new ApiError(
        403,
        "OWNER_PROTECTED",
        "The permanent owner role cannot be removed.",
      );
    await run(
      db,
      "UPDATE administrators SET active=0,updated_by=?,updated_at=? WHERE normalized_email=?",
      [session.uid, now(), email],
    );
    await audit(
      request,
      session.uid,
      "administrator_removed",
      "administrator",
      email,
    );
    return response({ ok: true }, 200, headers);
  }

  if (method === "GET" && matches(parts, "admin", "support")) {
    requireRole(session, ["owner", "admin", "restricted_admin"]);
    return response(
      await all(
        db,
        `SELECT s.id,s.subject,s.message,s.status,s.admin_notes,s.created_at,s.updated_at,u.email,u.display_name,
      (SELECT count(*) FROM support_attachments a WHERE a.support_id=s.id) AS attachment_count FROM support_messages s JOIN users u ON u.uid=s.owner_id ORDER BY s.created_at DESC LIMIT ?`,
        [pageLimit(url, 200, 500)],
      ),
      200,
      headers,
    );
  }

  if (method === "PATCH" && matches(parts, "admin", "support", ":id")) {
    requireRole(session, ["owner", "admin", "restricted_admin"]);
    const id = idPart(parts, 2);
    const body = await bodyJson(request);
    const status =
      body.status === "closed"
        ? "closed"
        : body.status === "in_progress"
          ? "in_progress"
          : "open";
    await run(
      db,
      "UPDATE support_messages SET status=?,admin_notes=?,assigned_to=?,updated_at=? WHERE id=?",
      [
        status,
        typeof body.adminNotes === "string"
          ? body.adminNotes.slice(0, 5000)
          : null,
        session.uid,
        now(),
        id,
      ],
    );
    await audit(
      request,
      session.uid,
      "support_updated",
      "support",
      id,
      undefined,
      { status },
    );
    return response({ ok: true }, 200, headers);
  }

  if (method === "GET" && matches(parts, "admin", "audit")) {
    requireRole(session, ["owner"]);
    const rows = await all<Record<string, unknown>>(
      db,
      "SELECT id,actor_id,action,target_type,target_id,before_state,after_state,ip_address,created_at FROM audit_logs ORDER BY created_at DESC LIMIT ?",
      [pageLimit(url, 250, 1000)],
    );
    return response(
      rows.map((row) => safeJsonFields(row, ["before_state", "after_state"])),
      200,
      headers,
    );
  }

  if (method === "POST" && matches(parts, "admin", "cleanup")) {
    requireRole(session, ["owner"]);
    const body = await bodyJson(request);
    const dryRun = body.dryRun !== false;
    const cutoffs = {
      sessions: new Date(Date.now() - 90 * 24 * 60 * 60_000).toISOString(),
      network: new Date(Date.now() - 180 * 24 * 60 * 60_000).toISOString(),
      notifications: new Date(Date.now() - 90 * 24 * 60 * 60_000).toISOString(),
      activity: new Date(Date.now() - 365 * 24 * 60 * 60_000).toISOString(),
      support: new Date(Date.now() - 365 * 24 * 60 * 60_000).toISOString(),
    };
    const counts = {
      sessions:
        (
          await first<{ count: number }>(
            db,
            "SELECT count(*) AS count FROM login_sessions WHERE ended_at IS NOT NULL AND ended_at<?",
            [cutoffs.sessions],
          )
        )?.count ?? 0,
      network:
        (
          await first<{ count: number }>(
            db,
            "SELECT count(*) AS count FROM network_access_logs WHERE occurred_at<?",
            [cutoffs.network],
          )
        )?.count ?? 0,
      notifications:
        (
          await first<{ count: number }>(
            db,
            "SELECT count(*) AS count FROM notifications WHERE created_at<?",
            [cutoffs.notifications],
          )
        )?.count ?? 0,
      activity:
        (
          await first<{ count: number }>(
            db,
            "SELECT count(*) AS count FROM activity_history WHERE created_at<?",
            [cutoffs.activity],
          )
        )?.count ?? 0,
      support:
        (
          await first<{ count: number }>(
            db,
            "SELECT count(*) AS count FROM support_messages WHERE status='closed' AND updated_at<?",
            [cutoffs.support],
          )
        )?.count ?? 0,
    };
    if (!dryRun) {
      await db.batch([
        db
          .prepare(
            "DELETE FROM login_sessions WHERE ended_at IS NOT NULL AND ended_at<?",
          )
          .bind(cutoffs.sessions),
        db
          .prepare("DELETE FROM network_access_logs WHERE occurred_at<?")
          .bind(cutoffs.network),
        db
          .prepare("DELETE FROM notifications WHERE created_at<?")
          .bind(cutoffs.notifications),
        db
          .prepare("DELETE FROM activity_history WHERE created_at<?")
          .bind(cutoffs.activity),
        db
          .prepare(
            "DELETE FROM support_messages WHERE status='closed' AND updated_at<?",
          )
          .bind(cutoffs.support),
      ]);
      await audit(
        request,
        session.uid,
        "retention_cleanup",
        "platform",
        "retention",
        undefined,
        counts,
      );
    }
    return response({ ok: true, dryRun, counts }, 200, headers);
  }

  throw new ApiError(404, "NOT_FOUND", "API route not found.");
}
