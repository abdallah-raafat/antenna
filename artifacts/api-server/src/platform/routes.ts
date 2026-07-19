import { Router, type Request, type Response } from "express";
import { OAuth2Client } from "google-auth-library";
import {
  createOpaqueToken,
  clearSessionCookie,
  hashPassword,
  hashToken,
  rateLimit,
  requirePlan,
  requireRole,
  requireSession,
  resolveSession,
  sessionFrom,
  setSessionCookie,
  verifyBotToken,
  verifyPassword,
} from "./security";
import {
  isUniqueViolation,
  PlatformError,
  query,
  transaction,
} from "./database";
import {
  MAX_GROUP_MEMBERS,
  MAX_RECORD_BYTES,
  OWNER_ADMIN_EMAIL,
  PLAN_CATALOG,
  PLAN_FEATURES,
  normalizeEmail,
  publicRole,
  type Plan,
} from "./config";
import { notifyOwnerOfSupport, sendTransactionalEmail } from "./email";

const router = Router();
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

function textValue(value: unknown, name: string, min = 1, max = 5000): string {
  if (typeof value !== "string")
    throw new PlatformError(400, "VALIDATION_ERROR", `${name} is required.`);
  const clean = value.trim();
  if (clean.length < min || clean.length > max)
    throw new PlatformError(
      400,
      "VALIDATION_ERROR",
      `${name} must be between ${min} and ${max} characters.`,
    );
  return clean;
}

function emailValue(value: unknown): string {
  const email = normalizeEmail(textValue(value, "Email", 3, 320));
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new PlatformError(
      400,
      "INVALID_EMAIL",
      "Enter a valid email address.",
    );
  return email;
}

function passwordValue(value: unknown): string {
  const password = textValue(value, "Password", 10, 200);
  if (!/[a-z]/i.test(password) || !/\d/.test(password))
    throw new PlatformError(
      400,
      "WEAK_PASSWORD",
      "Use at least 10 characters with a letter and number.",
    );
  return password;
}

function ipFrom(req: Request): string | null {
  const forwarded = req.headers["x-forwarded-for"];
  return (
    (typeof forwarded === "string"
      ? forwarded.split(",")[0]?.trim()
      : req.ip) || null
  );
}

function geoFrom(req: Request) {
  const header = (name: string) =>
    typeof req.headers[name] === "string"
      ? (req.headers[name] as string)
      : null;
  const lat = Number(header("x-vercel-ip-latitude") ?? header("cf-iplatitude"));
  const lng = Number(
    header("x-vercel-ip-longitude") ?? header("cf-iplongitude"),
  );
  return {
    country: header("x-vercel-ip-country") ?? header("cf-ipcountry"),
    region: header("x-vercel-ip-country-region"),
    city: header("x-vercel-ip-city"),
    latitude: Number.isFinite(lat) ? lat : null,
    longitude: Number.isFinite(lng) ? lng : null,
  };
}

async function audit(
  req: Request,
  actorId: string | null,
  action: string,
  targetType?: string,
  targetId?: string,
  before?: unknown,
  after?: unknown,
) {
  await query(
    `INSERT INTO audit_logs(actor_id, action, target_type, target_id, before_state, after_state, ip_address)
    VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)`,
    [
      actorId,
      action,
      targetType ?? null,
      targetId ?? null,
      before ? JSON.stringify(before) : null,
      after ? JSON.stringify(after) : null,
      ipFrom(req),
    ],
  );
}

async function addActivity(
  ownerId: string,
  action: string,
  entityType?: string,
  entityId?: string,
  summary?: string,
  metadata: unknown = {},
) {
  await query(
    `INSERT INTO activity_history(owner_id, action, entity_type, entity_id, summary, metadata)
    VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
    [
      ownerId,
      action,
      entityType ?? null,
      entityId ?? null,
      summary ?? null,
      JSON.stringify(metadata),
    ],
  );
}

async function startSession(
  req: Request,
  res: Response,
  ownerId: string,
): Promise<void> {
  const token = createOpaqueToken();
  const geo = geoFrom(req);
  const result = await query<{ id: string }>(
    `INSERT INTO login_sessions
    (owner_id, token_hash, user_agent, ip_address, country_code, region, city, latitude, longitude, expires_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now() + interval '30 days') RETURNING id`,
    [
      ownerId,
      hashToken(token),
      req.get("user-agent") ?? null,
      ipFrom(req),
      geo.country,
      geo.region,
      geo.city,
      geo.latitude,
      geo.longitude,
    ],
  );
  await query(
    `INSERT INTO network_access_logs(owner_id, session_id, event_type, ip_address, user_agent, country_code, region, city, latitude, longitude)
    VALUES ($1,$2,'login',$3,$4,$5,$6,$7,$8,$9)`,
    [
      ownerId,
      result.rows[0].id,
      ipFrom(req),
      req.get("user-agent") ?? null,
      geo.country,
      geo.region,
      geo.city,
      geo.latitude,
      geo.longitude,
    ],
  );
  setSessionCookie(res, token);
}

async function createEmailToken(
  ownerId: string,
  purpose: "verify_email" | "change_email",
  pendingEmail?: string,
) {
  const token = createOpaqueToken();
  await query(
    `UPDATE auth_tokens SET consumed_at = now() WHERE owner_id=$1 AND purpose=$2 AND consumed_at IS NULL`,
    [ownerId, purpose],
  );
  await query(
    `INSERT INTO auth_tokens(owner_id,purpose,token_hash,pending_email,expires_at)
    VALUES ($1,$2,$3,$4,now() + interval '30 minutes')`,
    [ownerId, purpose, hashToken(token), pendingEmail ?? null],
  );
  return token;
}

function authResponse(session: Awaited<ReturnType<typeof resolveSession>>) {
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
  };
}

router.get("/public/config", (_req, res) =>
  res.json({
    plans: PLAN_CATALOG,
    googleClientId: process.env.GOOGLE_CLIENT_ID ?? null,
    turnstileSiteKey: process.env.TURNSTILE_SITE_KEY ?? null,
    siteAuthEnabled: false,
    nativeAuthEnabled: true,
  }),
);

router.get("/auth/session", async (req, res, next) => {
  try {
    const session = await resolveSession(req);
    if (session)
      await query("UPDATE login_sessions SET last_seen_at=now() WHERE id=$1", [
        session.sessionId,
      ]);
    res.json(authResponse(session));
  } catch (error) {
    next(error);
  }
});

router.post(
  "/auth/register",
  rateLimit("register", 5, 15 * 60_000),
  async (req, res, next) => {
    try {
      await verifyBotToken(req.body.turnstileToken, req.ip);
      const email = emailValue(req.body.email);
      const displayName = textValue(
        req.body.displayName,
        "Display name",
        2,
        80,
      );
      const password = passwordValue(req.body.password);
      const passwordHash = await hashPassword(password);
      const ownerId = await transaction(async (client) => {
        const blocked = await client.query(
          "SELECT reason FROM access_control WHERE normalized_email=$1 AND blocked=true",
          [email],
        );
        if (blocked.rowCount)
          throw new PlatformError(
            403,
            "ACCOUNT_BLOCKED",
            blocked.rows[0].reason || "This account is blocked.",
          );
        const result = await client.query<{ uid: string }>(
          `INSERT INTO users(email,normalized_email,password_hash,display_name)
        VALUES ($1,$1,$2,$3) RETURNING uid`,
          [email, passwordHash, displayName],
        );
        return result.rows[0].uid;
      });
      await startSession(req, res, ownerId);
      const token = await createEmailToken(ownerId, "verify_email");
      const url = `${process.env.PUBLIC_APP_URL ?? `${req.protocol}://${req.get("host")}`}/verify?token=${encodeURIComponent(token)}`;
      await sendTransactionalEmail({
        to: email,
        subject: "Verify your Spark Squad account",
        html: `<p>Welcome to Spark Squad.</p><p><a href="${url}">Verify your email</a>. This link expires in 30 minutes.</p>`,
      });
      res
        .status(201)
        .json({
          ok: true,
          verificationRequired: true,
          ...(process.env.NODE_ENV !== "production"
            ? { developmentToken: token }
            : {}),
        });
    } catch (error) {
      if (isUniqueViolation(error))
        next(
          new PlatformError(
            409,
            "EMAIL_IN_USE",
            "An account already uses this email.",
          ),
        );
      else next(error);
    }
  },
);

router.post(
  "/auth/login",
  rateLimit("login", 10, 15 * 60_000),
  async (req, res, next) => {
    try {
      await verifyBotToken(req.body.turnstileToken, req.ip);
      const email = emailValue(req.body.email);
      const password = textValue(req.body.password, "Password", 1, 200);
      const result = await query<{ uid: string; password_hash: string | null }>(
        `SELECT u.uid,u.password_hash FROM users u
      LEFT JOIN access_control a ON a.normalized_email=u.normalized_email
      WHERE u.normalized_email=$1 AND u.deleted_at IS NULL AND COALESCE(a.blocked,false)=false`,
        [email],
      );
      const row = result.rows[0];
      if (
        !row?.password_hash ||
        !(await verifyPassword(password, row.password_hash))
      ) {
        await query(
          `INSERT INTO network_access_logs(owner_id,event_type,ip_address,user_agent,success,details)
        VALUES($1,'login_failed',$2,$3,false,$4::jsonb)`,
          [
            row?.uid ?? null,
            ipFrom(req),
            req.get("user-agent") ?? null,
            JSON.stringify({ normalizedEmail: email }),
          ],
        );
        throw new PlatformError(
          401,
          "INVALID_CREDENTIALS",
          "The email or password is incorrect.",
        );
      }
      await query("UPDATE users SET last_login_at=now() WHERE uid=$1", [
        row.uid,
      ]);
      await startSession(req, res, row.uid);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/auth/google",
  rateLimit("google", 10, 15 * 60_000),
  async (req, res, next) => {
    try {
      await verifyBotToken(req.body.turnstileToken, req.ip);
      if (!process.env.GOOGLE_CLIENT_ID)
        throw new PlatformError(
          503,
          "GOOGLE_NOT_CONFIGURED",
          "Google sign-in is not configured yet.",
        );
      const credential = textValue(
        req.body.credential,
        "Google credential",
        20,
        10000,
      );
      const ticket = await googleClient.verifyIdToken({
        idToken: credential,
        audience: process.env.GOOGLE_CLIENT_ID,
      });
      const payload = ticket.getPayload();
      if (!payload?.email || !payload.email_verified || !payload.sub)
        throw new PlatformError(
          401,
          "GOOGLE_IDENTITY_INVALID",
          "Google did not provide a verified email.",
        );
      const email = normalizeEmail(payload.email);
      const ownerId = await transaction(async (client) => {
        const blocked = await client.query(
          "SELECT 1 FROM access_control WHERE normalized_email=$1 AND blocked=true",
          [email],
        );
        if (blocked.rowCount)
          throw new PlatformError(
            403,
            "ACCOUNT_BLOCKED",
            "This account is blocked.",
          );
        const existing = await client.query<{ uid: string }>(
          "SELECT uid FROM users WHERE normalized_email=$1 AND deleted_at IS NULL FOR UPDATE",
          [email],
        );
        if (existing.rows[0]) {
          await client.query(
            `UPDATE users SET google_subject=$1,email_verified=true,avatar_url=COALESCE(avatar_url,$2),updated_at=now() WHERE uid=$3`,
            [payload.sub, payload.picture ?? null, existing.rows[0].uid],
          );
          return existing.rows[0].uid;
        }
        const created = await client.query<{ uid: string }>(
          `INSERT INTO users(email,normalized_email,google_subject,display_name,avatar_url,email_verified)
        VALUES ($1,$1,$2,$3,$4,true) RETURNING uid`,
          [
            email,
            payload.sub,
            payload.name ?? email.split("@")[0],
            payload.picture ?? null,
          ],
        );
        return created.rows[0].uid;
      });
      await query(
        `INSERT INTO email_directory(normalized_email,owner_id,display_name,avatar_url)
      SELECT normalized_email,uid,display_name,avatar_url FROM users WHERE uid=$1
      ON CONFLICT(normalized_email) DO UPDATE SET display_name=excluded.display_name,avatar_url=excluded.avatar_url,updated_at=now()`,
        [ownerId],
      );
      await startSession(req, res, ownerId);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/auth/resend-verification",
  rateLimit("verification", 4, 15 * 60_000),
  async (req, res, next) => {
    try {
      const session = await resolveSession(req);
      if (!session)
        throw new PlatformError(401, "AUTH_REQUIRED", "Please sign in first.");
      if (session.emailVerified) {
        res.json({ ok: true });
        return;
      }
      const token = await createEmailToken(session.uid, "verify_email");
      const url = `${process.env.PUBLIC_APP_URL ?? `${req.protocol}://${req.get("host")}`}/verify?token=${encodeURIComponent(token)}`;
      await sendTransactionalEmail({
        to: session.email,
        subject: "Verify your Spark Squad account",
        html: `<p><a href="${url}">Verify your email</a>. This link expires in 30 minutes.</p>`,
      });
      res.json({
        ok: true,
        ...(process.env.NODE_ENV !== "production"
          ? { developmentToken: token }
          : {}),
      });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/auth/confirm-verification",
  rateLimit("confirm", 10, 15 * 60_000),
  async (req, res, next) => {
    try {
      const token = textValue(req.body.token, "Verification token", 20, 200);
      const ownerId = await transaction(async (client) => {
        const result = await client.query<{ id: string; owner_id: string }>(
          `SELECT id,owner_id FROM auth_tokens
        WHERE token_hash=$1 AND purpose='verify_email' AND consumed_at IS NULL AND expires_at>now() FOR UPDATE`,
          [hashToken(token)],
        );
        const row = result.rows[0];
        if (!row)
          throw new PlatformError(
            400,
            "TOKEN_INVALID",
            "This verification link is invalid or expired.",
          );
        await client.query(
          "UPDATE auth_tokens SET consumed_at=now() WHERE id=$1",
          [row.id],
        );
        await client.query(
          "UPDATE users SET email_verified=true,updated_at=now() WHERE uid=$1",
          [row.owner_id],
        );
        await client.query(
          `INSERT INTO email_directory(normalized_email,owner_id,display_name,avatar_url)
        SELECT normalized_email,uid,display_name,avatar_url FROM users WHERE uid=$1 ON CONFLICT(normalized_email) DO UPDATE SET display_name=excluded.display_name,avatar_url=excluded.avatar_url,updated_at=now()`,
          [row.owner_id],
        );
        return row.owner_id;
      });
      await addActivity(
        ownerId,
        "email_verified",
        "account",
        ownerId,
        "Email address verified",
      );
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  },
);

router.post("/auth/logout", async (req, res, next) => {
  try {
    const session = await resolveSession(req);
    if (session)
      await query("UPDATE login_sessions SET ended_at=now() WHERE id=$1", [
        session.sessionId,
      ]);
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.use(requireSession);

router.get("/account", async (_req, res, next) => {
  try {
    const s = sessionFrom(res);
    const result = await query(
      `SELECT u.uid,u.email,u.display_name,u.phone,u.country_code,u.occupation,u.organization,u.avatar_url,u.email_verified,u.profile_complete,u.created_at,u.last_login_at,
      (SELECT count(*) FROM saved_records r WHERE r.owner_id=u.uid) AS project_count,
      (SELECT count(*) FROM activity_history a WHERE a.owner_id=u.uid) AS activity_count
      FROM users u WHERE u.uid=$1`,
      [s.uid],
    );
    res.json({
      ...result.rows[0],
      role: publicRole(s.role),
      internalRole: s.role,
      plan: s.plan,
      features: PLAN_FEATURES[s.plan],
    });
  } catch (error) {
    next(error);
  }
});

router.patch("/account/profile", async (req, res, next) => {
  try {
    const s = sessionFrom(res);
    const displayName = textValue(req.body.displayName, "Display name", 2, 80);
    const country = textValue(
      req.body.countryCode,
      "Country",
      2,
      2,
    ).toUpperCase();
    if (!/^[A-Z]{2}$/.test(country))
      throw new PlatformError(
        400,
        "INVALID_COUNTRY",
        "Choose a valid ISO country.",
      );
    const occupation =
      typeof req.body.occupation === "string"
        ? req.body.occupation.trim().toLowerCase()
        : "other";
    if (
      ![
        "student",
        "engineer",
        "educator",
        "researcher",
        "developer",
        "designer",
        "professional",
        "hobbyist",
        "other",
      ].includes(occupation)
    )
      throw new PlatformError(
        400,
        "INVALID_OCCUPATION",
        "Choose a valid occupation.",
      );
    const phone =
      typeof req.body.phone === "string"
        ? req.body.phone.trim().slice(0, 40) || null
        : null;
    const organization =
      typeof req.body.organization === "string"
        ? req.body.organization.trim().slice(0, 120) || null
        : null;
    await transaction(async (client) => {
      await client.query(
        `UPDATE users SET display_name=$1,phone=$2,country_code=$3,occupation=$4,organization=$5,profile_complete=true,updated_at=now() WHERE uid=$6`,
        [displayName, phone, country, occupation, organization, s.uid],
      );
      await client.query(
        "UPDATE email_directory SET display_name=$1,updated_at=now() WHERE owner_id=$2",
        [displayName, s.uid],
      );
    });
    await addActivity(
      s.uid,
      "profile_updated",
      "account",
      s.uid,
      "Profile updated",
    );
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/account/set-password",
  rateLimit("set-password", 5, 15 * 60_000),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const password = passwordValue(req.body.password);
      await query(
        "UPDATE users SET password_hash=$1,updated_at=now() WHERE uid=$2",
        [await hashPassword(password), s.uid],
      );
      await audit(req, s.uid, "password_set", "user", s.uid);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/account",
  rateLimit("delete-account", 3, 60 * 60_000),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      if (s.normalizedEmail === OWNER_ADMIN_EMAIL)
        throw new PlatformError(
          403,
          "OWNER_PROTECTED",
          "The canonical owner account cannot be deleted.",
        );
      const row = (
        await query<{ password_hash: string | null }>(
          "SELECT password_hash FROM users WHERE uid=$1",
          [s.uid],
        )
      ).rows[0];
      if (
        !row?.password_hash ||
        !(await verifyPassword(
          textValue(req.body.password, "Password", 1, 200),
          row.password_hash,
        ))
      )
        throw new PlatformError(
          401,
          "REAUTH_REQUIRED",
          "Confirm your password to delete this account.",
        );
      await audit(req, s.uid, "account_deleted", "user", s.uid);
      await query("DELETE FROM users WHERE uid=$1", [s.uid]);
      clearSessionCookie(res);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/account/email-change/request",
  rateLimit("email-change", 4, 30 * 60_000),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      if (s.normalizedEmail === OWNER_ADMIN_EMAIL)
        throw new PlatformError(
          403,
          "OWNER_EMAIL_IMMUTABLE",
          "The canonical owner email cannot be changed here.",
        );
      const newEmail = emailValue(req.body.newEmail);
      const row = (
        await query<{ password_hash: string | null }>(
          "SELECT password_hash FROM users WHERE uid=$1",
          [s.uid],
        )
      ).rows[0];
      if (
        !row?.password_hash ||
        !(await verifyPassword(
          textValue(req.body.password, "Password", 1, 200),
          row.password_hash,
        ))
      )
        throw new PlatformError(
          401,
          "REAUTH_REQUIRED",
          "Confirm your password to change email.",
        );
      const exists = await query(
        "SELECT 1 FROM users WHERE normalized_email=$1 AND deleted_at IS NULL",
        [newEmail],
      );
      if (exists.rowCount)
        throw new PlatformError(
          409,
          "EMAIL_IN_USE",
          "An account already uses this email.",
        );
      const token = await createEmailToken(s.uid, "change_email", newEmail);
      const url = `${process.env.PUBLIC_APP_URL ?? `${req.protocol}://${req.get("host")}`}/verify?mode=email-change&token=${encodeURIComponent(token)}`;
      await sendTransactionalEmail({
        to: newEmail,
        subject: "Confirm your new Spark Squad email",
        html: `<p><a href="${url}">Confirm this email change</a>. The link expires in 30 minutes.</p>`,
      });
      res.json({
        ok: true,
        ...(process.env.NODE_ENV !== "production"
          ? { developmentToken: token }
          : {}),
      });
    } catch (error) {
      next(error);
    }
  },
);

router.post("/account/email-change/confirm", async (req, res, next) => {
  try {
    const s = sessionFrom(res);
    const token = textValue(req.body.token, "Token", 20, 200);
    const changed = await transaction(async (client) => {
      const found = await client.query<{ id: string; pending_email: string }>(
        `SELECT id,pending_email FROM auth_tokens WHERE owner_id=$1 AND token_hash=$2 AND purpose='change_email' AND consumed_at IS NULL AND expires_at>now() FOR UPDATE`,
        [s.uid, hashToken(token)],
      );
      if (!found.rows[0]?.pending_email)
        throw new PlatformError(
          400,
          "TOKEN_INVALID",
          "This email-change link is invalid or expired.",
        );
      const email = found.rows[0].pending_email;
      await client.query("DELETE FROM email_directory WHERE owner_id=$1", [
        s.uid,
      ]);
      await client.query(
        "UPDATE users SET email=$1,normalized_email=$1,google_subject=NULL,updated_at=now() WHERE uid=$2",
        [email, s.uid],
      );
      await client.query(
        `INSERT INTO email_directory(normalized_email,owner_id,display_name,avatar_url) SELECT normalized_email,uid,display_name,avatar_url FROM users WHERE uid=$1`,
        [s.uid],
      );
      await client.query(
        "UPDATE auth_tokens SET consumed_at=now() WHERE id=$1",
        [found.rows[0].id],
      );
      return email;
    });
    await audit(
      req,
      s.uid,
      "email_changed",
      "user",
      s.uid,
      { email: s.email },
      { email: changed },
    );
    res.json({ ok: true });
  } catch (error) {
    if (isUniqueViolation(error))
      next(
        new PlatformError(
          409,
          "EMAIL_IN_USE",
          "An account already uses this email.",
        ),
      );
    else next(error);
  }
});

router.get("/plans", (_req, res) => {
  const s = sessionFrom(res);
  res.json({
    current: s.plan,
    features: PLAN_FEATURES[s.plan],
    catalog: PLAN_CATALOG,
  });
});

router.post(
  "/plans/redeem",
  rateLimit("redeem", 10, 15 * 60_000),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const code = textValue(
        req.body.code,
        "Invitation code",
        4,
        80,
      ).toUpperCase();
      const plan = await transaction(async (client) => {
        const found = await client.query<{
          plan: Plan;
          max_redemptions: number;
          redemption_count: number;
        }>(
          `SELECT plan,max_redemptions,redemption_count FROM subscription_invitations WHERE code=$1 AND active=true AND (expires_at IS NULL OR expires_at>now()) FOR UPDATE`,
          [code],
        );
        const invitation = found.rows[0];
        if (
          !invitation ||
          invitation.redemption_count >= invitation.max_redemptions
        )
          throw new PlatformError(
            400,
            "INVITATION_INVALID",
            "This invitation code is invalid, expired, or fully redeemed.",
          );
        const previous = await client.query(
          "SELECT 1 FROM subscription_invitation_redemptions WHERE code=$1 AND user_id=$2",
          [code, s.uid],
        );
        if (previous.rowCount)
          throw new PlatformError(
            409,
            "ALREADY_REDEEMED",
            "You already redeemed this invitation.",
          );
        await client.query(
          "INSERT INTO subscription_invitation_redemptions(code,user_id,plan) VALUES ($1,$2,$3)",
          [code, s.uid, invitation.plan],
        );
        await client.query(
          "UPDATE subscription_invitations SET redemption_count=redemption_count+1,updated_at=now() WHERE code=$1",
          [code],
        );
        return invitation.plan;
      });
      await addActivity(
        s.uid,
        "invitation_redeemed",
        "subscription",
        code,
        `${plan} access activated`,
      );
      res.json({ ok: true, plan });
    } catch (error) {
      next(error);
    }
  },
);

router.get("/saves", requirePlan("basic"), async (_req, res, next) => {
  try {
    const s = sessionFrom(res);
    const result = await query(
      "SELECT id,name,record_type,schema_version,input_snapshot,output_snapshot,notes,tags,created_at,updated_at FROM saved_records WHERE owner_id=$1 ORDER BY updated_at DESC",
      [s.uid],
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});
router.post("/saves", requirePlan("basic"), async (req, res, next) => {
  try {
    const s = sessionFrom(res);
    const bodySize = Buffer.byteLength(JSON.stringify(req.body));
    if (bodySize > MAX_RECORD_BYTES)
      throw new PlatformError(
        413,
        "RECORD_TOO_LARGE",
        "This saved record is too large.",
      );
    const name = textValue(req.body.name, "Name", 1, 120);
    const result = await query<{ id: string }>(
      `INSERT INTO saved_records(owner_id,name,record_type,input_snapshot,output_snapshot,notes,tags) VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7) RETURNING id`,
      [
        s.uid,
        name,
        typeof req.body.recordType === "string"
          ? req.body.recordType.slice(0, 40)
          : "simulation",
        JSON.stringify(req.body.inputSnapshot ?? {}),
        JSON.stringify(req.body.outputSnapshot ?? {}),
        typeof req.body.notes === "string"
          ? req.body.notes.slice(0, 2000)
          : null,
        Array.isArray(req.body.tags)
          ? req.body.tags.slice(0, 20).map(String)
          : [],
      ],
    );
    await addActivity(
      s.uid,
      "record_saved",
      "saved_record",
      result.rows[0].id,
      `Saved ${name}`,
    );
    res.status(201).json({ id: result.rows[0].id });
  } catch (error) {
    next(error);
  }
});
router.patch("/saves/:id", requirePlan("basic"), async (req, res, next) => {
  try {
    const s = sessionFrom(res);
    const name = textValue(req.body.name, "Name", 1, 120);
    const result = await query(
      `UPDATE saved_records SET name=$1,notes=$2,tags=$3,updated_at=now() WHERE id=$4 AND owner_id=$5`,
      [
        name,
        typeof req.body.notes === "string"
          ? req.body.notes.slice(0, 2000)
          : null,
        Array.isArray(req.body.tags)
          ? req.body.tags.slice(0, 20).map(String)
          : [],
        req.params.id,
        s.uid,
      ],
    );
    if (!result.rowCount)
      throw new PlatformError(404, "NOT_FOUND", "Saved record not found.");
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});
router.delete("/saves/:id", requirePlan("basic"), async (req, res, next) => {
  try {
    const s = sessionFrom(res);
    const result = await query(
      "DELETE FROM saved_records WHERE id=$1 AND owner_id=$2",
      [req.params.id, s.uid],
    );
    if (!result.rowCount)
      throw new PlatformError(404, "NOT_FOUND", "Saved record not found.");
    await addActivity(
      s.uid,
      "record_deleted",
      "saved_record",
      String(req.params.id),
      "Deleted saved record",
    );
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.get("/activity", requirePlan("basic"), async (req, res, next) => {
  try {
    const s = sessionFrom(res);
    const limit = Math.min(Number(req.query.limit) || 50, 100);
    const result = await query(
      "SELECT id,action,entity_type,entity_id,summary,metadata,created_at FROM activity_history WHERE owner_id=$1 ORDER BY created_at DESC LIMIT $2",
      [s.uid, limit],
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});

router.get("/directory", requirePlan("pro"), async (req, res, next) => {
  try {
    const s = sessionFrom(res);
    const email = emailValue(req.query.email);
    const result = await query(
      "SELECT owner_id,display_name,avatar_url FROM email_directory WHERE normalized_email=$1 AND owner_id<>$2 AND searchable=true",
      [email, s.uid],
    );
    res.json(result.rows[0] ?? null);
  } catch (error) {
    next(error);
  }
});
router.post("/friends/requests", requirePlan("pro"), async (req, res, next) => {
  try {
    const s = sessionFrom(res);
    const email = emailValue(req.body.email);
    const target = await query<{ owner_id: string; display_name: string }>(
      "SELECT owner_id,display_name FROM email_directory WHERE normalized_email=$1 AND searchable=true",
      [email],
    );
    const person = target.rows[0];
    if (!person || person.owner_id === s.uid)
      throw new PlatformError(
        404,
        "USER_NOT_FOUND",
        "No verified user was found for that exact email.",
      );
    const already = await query(
      "SELECT 1 FROM friendships WHERE user_a=LEAST($1::uuid,$2::uuid) AND user_b=GREATEST($1::uuid,$2::uuid)",
      [s.uid, person.owner_id],
    );
    if (already.rowCount)
      throw new PlatformError(
        409,
        "ALREADY_FRIENDS",
        "You are already connected.",
      );
    const created = await query<{ id: string }>(
      "INSERT INTO friend_requests(sender_id,recipient_id) VALUES($1,$2) RETURNING id",
      [s.uid, person.owner_id],
    );
    await query(
      "INSERT INTO notifications(owner_id,category,title,body,payload) VALUES($1,'friend_request','New friend request',$2,$3::jsonb)",
      [
        person.owner_id,
        `${s.displayName} sent you a friend request.`,
        JSON.stringify({ requestId: created.rows[0].id }),
      ],
    );
    res.status(201).json({ id: created.rows[0].id });
  } catch (error) {
    if (isUniqueViolation(error))
      next(
        new PlatformError(
          409,
          "REQUEST_EXISTS",
          "A friend request is already pending.",
        ),
      );
    else next(error);
  }
});
router.get("/friends", requirePlan("pro"), async (_req, res, next) => {
  try {
    const s = sessionFrom(res);
    const [friends, requests] = await Promise.all([
      query(
        `SELECT u.uid,u.display_name,u.email,u.avatar_url,f.created_at FROM friendships f JOIN users u ON u.uid=CASE WHEN f.user_a=$1 THEN f.user_b ELSE f.user_a END WHERE f.user_a=$1 OR f.user_b=$1 ORDER BY u.display_name`,
        [s.uid],
      ),
      query(
        `SELECT r.id,r.status,r.created_at,u.uid AS sender_id,u.display_name,u.email,u.avatar_url FROM friend_requests r JOIN users u ON u.uid=r.sender_id WHERE r.recipient_id=$1 AND r.status='pending' ORDER BY r.created_at DESC`,
        [s.uid],
      ),
    ]);
    res.json({ friends: friends.rows, requests: requests.rows });
  } catch (error) {
    next(error);
  }
});
router.post(
  "/friends/requests/:id/respond",
  requirePlan("pro"),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const accept = req.body.accept === true;
      const conversationId = await transaction(async (client) => {
        const found = await client.query<{ sender_id: string }>(
          "SELECT sender_id FROM friend_requests WHERE id=$1 AND recipient_id=$2 AND status='pending' FOR UPDATE",
          [req.params.id, s.uid],
        );
        if (!found.rows[0])
          throw new PlatformError(
            404,
            "NOT_FOUND",
            "Pending friend request not found.",
          );
        const other = found.rows[0].sender_id;
        await client.query(
          "UPDATE friend_requests SET status=$1,responded_at=now() WHERE id=$2",
          [accept ? "accepted" : "declined", req.params.id],
        );
        if (!accept) return null;
        const a = [s.uid, other].sort();
        await client.query(
          "INSERT INTO friendships(user_a,user_b) VALUES($1,$2) ON CONFLICT DO NOTHING",
          a,
        );
        const key = a.join(":");
        const convo = await client.query<{ id: string }>(
          "INSERT INTO conversations(kind,created_by,direct_key) VALUES('direct',$1,$2) ON CONFLICT(direct_key) DO UPDATE SET updated_at=now() RETURNING id",
          [s.uid, key],
        );
        await client.query(
          "INSERT INTO conversation_members(conversation_id,user_id) VALUES($1,$2),($1,$3) ON CONFLICT DO NOTHING",
          [convo.rows[0].id, s.uid, other],
        );
        return convo.rows[0].id;
      });
      res.json({ ok: true, conversationId });
    } catch (error) {
      next(error);
    }
  },
);
router.delete("/friends/:id", requirePlan("pro"), async (req, res, next) => {
  try {
    const s = sessionFrom(res);
    const a = [s.uid, String(req.params.id)].sort();
    const result = await query(
      "DELETE FROM friendships WHERE user_a=$1 AND user_b=$2",
      a,
    );
    if (!result.rowCount)
      throw new PlatformError(404, "NOT_FOUND", "Friendship not found.");
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.get("/conversations", requirePlan("pro"), async (_req, res, next) => {
  try {
    const s = sessionFrom(res);
    const result = await query(
      `SELECT c.id,c.kind,c.title,c.updated_at,(SELECT body FROM conversation_messages m WHERE m.conversation_id=c.id AND m.deleted_at IS NULL ORDER BY m.created_at DESC LIMIT 1) last_message FROM conversation_members cm JOIN conversations c ON c.id=cm.conversation_id WHERE cm.user_id=$1 AND cm.left_at IS NULL ORDER BY c.updated_at DESC`,
      [s.uid],
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});
router.post(
  "/conversations/groups",
  requirePlan("pro"),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const title = textValue(req.body.title, "Group title", 2, 100);
      const members = Array.isArray(req.body.memberIds)
        ? [...new Set(req.body.memberIds.map(String))].filter(
            (id) => id !== s.uid,
          )
        : [];
      if (members.length < 1 || members.length >= MAX_GROUP_MEMBERS)
        throw new PlatformError(
          400,
          "INVALID_MEMBERS",
          "Choose between 1 and 49 other members.",
        );
      const id = await transaction(async (client) => {
        const count = await client.query<{ count: string }>(
          "SELECT count(*) FROM friendships WHERE (user_a=$1 AND user_b=ANY($2::uuid[])) OR (user_b=$1 AND user_a=ANY($2::uuid[]))",
          [s.uid, members],
        );
        if (Number(count.rows[0].count) !== members.length)
          throw new PlatformError(
            403,
            "FRIENDS_ONLY",
            "Groups can include friends only.",
          );
        const c = await client.query<{ id: string }>(
          "INSERT INTO conversations(kind,title,created_by) VALUES('group',$1,$2) RETURNING id",
          [title, s.uid],
        );
        await client.query(
          "INSERT INTO conversation_members(conversation_id,user_id,member_role) VALUES($1,$2,'owner')",
          [c.rows[0].id, s.uid],
        );
        for (const member of members)
          await client.query(
            "INSERT INTO conversation_members(conversation_id,user_id) VALUES($1,$2)",
            [c.rows[0].id, member],
          );
        return c.rows[0].id;
      });
      res.status(201).json({ id });
    } catch (error) {
      next(error);
    }
  },
);
router.post(
  "/conversations/:id/members",
  requirePlan("pro"),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const memberId = textValue(req.body.userId, "User", 20, 60);
      await transaction(async (client) => {
        const group = await client.query(
          "SELECT 1 FROM conversations c JOIN conversation_members cm ON cm.conversation_id=c.id WHERE c.id=$1 AND c.kind='group' AND cm.user_id=$2 AND cm.member_role='owner' AND cm.left_at IS NULL FOR UPDATE",
          [req.params.id, s.uid],
        );
        if (!group.rowCount)
          throw new PlatformError(
            403,
            "PERMISSION_DENIED",
            "Only the group owner can add members.",
          );
        const size = await client.query<{ count: string }>(
          "SELECT count(*) FROM conversation_members WHERE conversation_id=$1 AND left_at IS NULL",
          [req.params.id],
        );
        if (Number(size.rows[0].count) >= MAX_GROUP_MEMBERS)
          throw new PlatformError(400, "GROUP_FULL", "This group is full.");
        const friendship = await client.query(
          "SELECT 1 FROM friendships WHERE user_a=LEAST($1::uuid,$2::uuid) AND user_b=GREATEST($1::uuid,$2::uuid)",
          [s.uid, memberId],
        );
        if (!friendship.rowCount)
          throw new PlatformError(
            403,
            "FRIENDS_ONLY",
            "Groups can include friends only.",
          );
        await client.query(
          "INSERT INTO conversation_members(conversation_id,user_id) VALUES($1,$2) ON CONFLICT(conversation_id,user_id) DO UPDATE SET left_at=NULL,joined_at=now()",
          [req.params.id, memberId],
        );
      });
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  },
);
router.delete(
  "/conversations/:id/members/:userId",
  requirePlan("pro"),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const result = await query(
        `UPDATE conversation_members target SET left_at=now() FROM conversation_members owner,conversations c WHERE target.conversation_id=$1 AND target.user_id=$2 AND owner.conversation_id=target.conversation_id AND owner.user_id=$3 AND owner.member_role='owner' AND owner.left_at IS NULL AND c.id=target.conversation_id AND c.kind='group' AND target.member_role<>'owner'`,
        [req.params.id, req.params.userId, s.uid],
      );
      if (!result.rowCount)
        throw new PlatformError(
          403,
          "PERMISSION_DENIED",
          "Only the group owner can remove a member.",
        );
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  },
);
router.post(
  "/conversations/:id/leave",
  requirePlan("pro"),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const result = await query(
        `UPDATE conversation_members cm SET left_at=now() FROM conversations c WHERE cm.conversation_id=$1 AND cm.user_id=$2 AND cm.member_role<>'owner' AND c.id=cm.conversation_id AND c.kind='group'`,
        [req.params.id, s.uid],
      );
      if (!result.rowCount)
        throw new PlatformError(
          400,
          "CANNOT_LEAVE",
          "The group owner must transfer ownership or remove the group.",
        );
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  },
);
router.get(
  "/conversations/:id/messages",
  requirePlan("pro"),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const allowed = await query(
        "SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2 AND left_at IS NULL",
        [req.params.id, s.uid],
      );
      if (!allowed.rowCount)
        throw new PlatformError(
          403,
          "PERMISSION_DENIED",
          "You are not a member of this conversation.",
        );
      const result = await query(
        `SELECT m.id,m.body,m.created_at,m.edited_at,u.uid AS sender_id,u.display_name,u.avatar_url FROM conversation_messages m LEFT JOIN users u ON u.uid=m.sender_id WHERE m.conversation_id=$1 AND m.deleted_at IS NULL ORDER BY m.created_at ASC LIMIT 500`,
        [req.params.id],
      );
      await query(
        "UPDATE conversation_members SET last_read_at=now() WHERE conversation_id=$1 AND user_id=$2",
        [req.params.id, s.uid],
      );
      res.json(result.rows);
    } catch (error) {
      next(error);
    }
  },
);
router.post(
  "/conversations/:id/messages",
  requirePlan("pro"),
  rateLimit("message", 60, 60_000),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const body = textValue(req.body.body, "Message", 1, 5000);
      const allowed = await query(
        "SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2 AND left_at IS NULL",
        [req.params.id, s.uid],
      );
      if (!allowed.rowCount)
        throw new PlatformError(
          403,
          "PERMISSION_DENIED",
          "You are not a member of this conversation.",
        );
      const result = await query<{ id: string }>(
        "INSERT INTO conversation_messages(conversation_id,sender_id,body) VALUES($1,$2,$3) RETURNING id",
        [req.params.id, s.uid, body],
      );
      await query("UPDATE conversations SET updated_at=now() WHERE id=$1", [
        req.params.id,
      ]);
      await query(
        `INSERT INTO notifications(owner_id,category,title,body,payload) SELECT user_id,'message',$1,$2,$3::jsonb FROM conversation_members WHERE conversation_id=$4 AND user_id<>$5 AND left_at IS NULL`,
        [
          s.displayName,
          body.slice(0, 160),
          JSON.stringify({
            conversationId: req.params.id,
            messageId: result.rows[0].id,
          }),
          req.params.id,
          s.uid,
        ],
      );
      res.status(201).json({ id: result.rows[0].id });
    } catch (error) {
      next(error);
    }
  },
);

router.post("/saves/:id/share", requirePlan("pro"), async (req, res, next) => {
  try {
    const s = sessionFrom(res);
    const recipient = emailValue(req.body.email);
    const target = await query<{ owner_id: string }>(
      "SELECT owner_id FROM email_directory WHERE normalized_email=$1",
      [recipient],
    );
    if (!target.rows[0])
      throw new PlatformError(
        404,
        "USER_NOT_FOUND",
        "No verified user was found for that exact email.",
      );
    const owned = await query(
      "SELECT 1 FROM saved_records WHERE id=$1 AND owner_id=$2",
      [req.params.id, s.uid],
    );
    if (!owned.rowCount)
      throw new PlatformError(404, "NOT_FOUND", "Saved record not found.");
    await query(
      "INSERT INTO shared_records(record_id,owner_id,recipient_id,permission) VALUES($1,$2,$3,$4) ON CONFLICT(record_id,recipient_id) DO UPDATE SET permission=excluded.permission,revoked_at=NULL",
      [
        req.params.id,
        s.uid,
        target.rows[0].owner_id,
        req.body.permission === "copy" ? "copy" : "view",
      ],
    );
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});
router.get("/shared", requirePlan("pro"), async (_req, res, next) => {
  try {
    const s = sessionFrom(res);
    const result = await query(
      `SELECT sh.id,sh.permission,sh.created_at,r.id AS record_id,r.name,r.record_type,r.input_snapshot,r.output_snapshot,u.display_name AS owner_name FROM shared_records sh JOIN saved_records r ON r.id=sh.record_id JOIN users u ON u.uid=sh.owner_id WHERE sh.recipient_id=$1 AND sh.revoked_at IS NULL ORDER BY sh.created_at DESC`,
      [s.uid],
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});

router.get("/notifications", async (_req, res, next) => {
  try {
    const s = sessionFrom(res);
    const result = await query(
      "SELECT id,category,title,body,payload,read_at,created_at FROM notifications WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 100",
      [s.uid],
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});
router.post("/notifications/:id/read", async (req, res, next) => {
  try {
    const s = sessionFrom(res);
    await query(
      "UPDATE notifications SET read_at=now() WHERE id=$1 AND owner_id=$2",
      [req.params.id, s.uid],
    );
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});
router.get("/events", async (_req, res, next) => {
  try {
    const s = sessionFrom(res);
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();
    let cursor = new Date().toISOString();
    res.write(`event: ready\ndata: ${JSON.stringify({ connected: true })}\n\n`);
    const tick = async () => {
      const found = await query(
        "SELECT id,category,title,body,payload,created_at FROM notifications WHERE owner_id=$1 AND created_at>$2 ORDER BY created_at ASC LIMIT 100",
        [s.uid, cursor],
      );
      for (const event of found.rows) {
        cursor = new Date(event.created_at as string).toISOString();
        res.write(`event: platform\ndata: ${JSON.stringify(event)}\n\n`);
      }
      res.write(": keepalive\n\n");
    };
    const timer = setInterval(
      () => void tick().catch(() => clearInterval(timer)),
      4000,
    );
    _req.on("close", () => clearInterval(timer));
  } catch (error) {
    next(error);
  }
});

router.post(
  "/support",
  rateLimit("support", 5, 60 * 60_000),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const subject = textValue(req.body.subject, "Subject", 3, 160);
      const message = textValue(req.body.message, "Message", 10, 5000);
      const created = await query<{ id: string }>(
        "INSERT INTO support_messages(owner_id,subject,message) VALUES($1,$2,$3) RETURNING id",
        [s.uid, subject, message],
      );
      const delivered = await notifyOwnerOfSupport({
        reporterName: s.displayName,
        replyEmail: s.email,
        subject,
        message,
      });
      await addActivity(
        s.uid,
        "support_submitted",
        "support",
        created.rows[0].id,
        "Support request submitted",
      );
      res
        .status(201)
        .json({ id: created.rows[0].id, emailDelivered: delivered });
    } catch (error) {
      next(error);
    }
  },
);
router.get("/support", async (_req, res, next) => {
  try {
    const s = sessionFrom(res);
    const result = await query(
      "SELECT id,subject,message,status,admin_notes,created_at,updated_at FROM support_messages WHERE owner_id=$1 ORDER BY created_at DESC",
      [s.uid],
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});

router.post("/sessions/heartbeat", async (req, res, next) => {
  try {
    const s = sessionFrom(res);
    await query("UPDATE login_sessions SET last_seen_at=now() WHERE id=$1", [
      s.sessionId,
    ]);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});
router.get("/sessions", async (_req, res, next) => {
  try {
    const s = sessionFrom(res);
    const result = await query(
      "SELECT id,user_agent,ip_address,country_code,region,city,latitude,longitude,started_at,last_seen_at,ended_at FROM login_sessions WHERE owner_id=$1 ORDER BY started_at DESC LIMIT 50",
      [s.uid],
    );
    res.json({
      notice:
        "Location is approximate and is supplied by the hosting network when available.",
      sessions: result.rows,
    });
  } catch (error) {
    next(error);
  }
});

router.get(
  "/admin/overview",
  requireRole(["owner", "admin", "restricted_admin"]),
  async (_req, res, next) => {
    try {
      const [users, sessions, support, plans] = await Promise.all([
        query(
          "SELECT count(*)::int total,count(*) FILTER(WHERE created_at>now()-interval '30 days')::int recent FROM users WHERE deleted_at IS NULL",
        ),
        query(
          "SELECT count(*)::int active FROM login_sessions WHERE ended_at IS NULL AND last_seen_at>now()-interval '15 minutes'",
        ),
        query(
          "SELECT count(*)::int open FROM support_messages WHERE status<>'closed'",
        ),
        query(
          "SELECT COALESCE(direct_plan,'free') plan,count(*)::int count FROM users WHERE deleted_at IS NULL GROUP BY 1",
        ),
      ]);
      res.json({
        users: users.rows[0],
        sessions: sessions.rows[0],
        support: support.rows[0],
        plans: plans.rows,
      });
    } catch (error) {
      next(error);
    }
  },
);
router.get(
  "/admin/users",
  requireRole(["owner", "admin", "restricted_admin"]),
  async (req, res, next) => {
    try {
      const q =
        typeof req.query.q === "string" ? `%${req.query.q.trim()}%` : "%";
      const result = await query(
        `SELECT u.uid,u.email,u.display_name,u.email_verified,u.profile_complete,u.direct_plan,u.created_at,u.last_login_at,COALESCE(a.blocked,false) blocked,a.reason FROM users u LEFT JOIN access_control a ON a.normalized_email=u.normalized_email WHERE u.deleted_at IS NULL AND (u.email ILIKE $1 OR u.display_name ILIKE $1) ORDER BY u.created_at DESC LIMIT 200`,
        [q],
      );
      res.json(result.rows);
    } catch (error) {
      next(error);
    }
  },
);
router.post(
  "/admin/invitations",
  requireRole(["owner", "admin"]),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const plan = req.body.plan === "pro" ? "pro" : "basic";
      const code =
        typeof req.body.code === "string" && req.body.code.trim()
          ? req.body.code.trim().toUpperCase()
          : createOpaqueToken().slice(0, 12).toUpperCase();
      const max = Math.min(
        Math.max(Number(req.body.maxRedemptions) || 1, 1),
        10000,
      );
      await query(
        "INSERT INTO subscription_invitations(code,plan,label,max_redemptions,expires_at,created_by) VALUES($1,$2,$3,$4,$5,$6)",
        [
          code,
          plan,
          typeof req.body.label === "string"
            ? req.body.label.slice(0, 120)
            : null,
          max,
          req.body.expiresAt ? new Date(req.body.expiresAt) : null,
          s.uid,
        ],
      );
      await audit(
        req,
        s.uid,
        "invitation_created",
        "invitation",
        code,
        undefined,
        { plan, max },
      );
      res.status(201).json({ code });
    } catch (error) {
      if (isUniqueViolation(error))
        next(
          new PlatformError(
            409,
            "CODE_EXISTS",
            "That invitation code already exists.",
          ),
        );
      else next(error);
    }
  },
);
router.get(
  "/admin/invitations",
  requireRole(["owner", "admin", "restricted_admin"]),
  async (_req, res, next) => {
    try {
      const result = await query(
        "SELECT code,plan,label,max_redemptions,redemption_count,active,expires_at,created_at FROM subscription_invitations ORDER BY created_at DESC",
      );
      res.json(result.rows);
    } catch (error) {
      next(error);
    }
  },
);
router.patch(
  "/admin/invitations/:code",
  requireRole(["owner", "admin"]),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const active = req.body.active === true;
      const result = await query(
        "UPDATE subscription_invitations SET active=$1,updated_at=now() WHERE code=$2",
        [active, String(req.params.code).toUpperCase()],
      );
      if (!result.rowCount)
        throw new PlatformError(404, "NOT_FOUND", "Invitation not found.");
      await audit(
        req,
        s.uid,
        active ? "invitation_activated" : "invitation_deactivated",
        "invitation",
        String(req.params.code),
      );
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  },
);
router.delete(
  "/admin/invitations/:code",
  requireRole(["owner"]),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      await audit(
        req,
        s.uid,
        "invitation_deleted",
        "invitation",
        String(req.params.code),
      );
      const result = await query(
        "DELETE FROM subscription_invitations WHERE code=$1",
        [String(req.params.code).toUpperCase()],
      );
      if (!result.rowCount)
        throw new PlatformError(404, "NOT_FOUND", "Invitation not found.");
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  },
);
router.patch(
  "/admin/users/:id/plan",
  requireRole(["owner", "admin"]),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const plan =
        req.body.plan === null
          ? null
          : req.body.plan === "pro"
            ? "pro"
            : req.body.plan === "basic"
              ? "basic"
              : (() => {
                  throw new PlatformError(
                    400,
                    "INVALID_PLAN",
                    "Choose Basic, Pro, or no direct plan.",
                  );
                })();
      const before = (
        await query("SELECT direct_plan FROM users WHERE uid=$1", [
          req.params.id,
        ])
      ).rows[0];
      await query(
        "UPDATE users SET direct_plan=$1,updated_at=now() WHERE uid=$2",
        [plan, req.params.id],
      );
      await audit(
        req,
        s.uid,
        "user_plan_changed",
        "user",
        String(req.params.id),
        before,
        { direct_plan: plan },
      );
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  },
);
router.post(
  "/admin/users/:id/block",
  requireRole(["owner"]),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const target = (
        await query<{ normalized_email: string }>(
          "SELECT normalized_email FROM users WHERE uid=$1",
          [req.params.id],
        )
      ).rows[0];
      if (!target) throw new PlatformError(404, "NOT_FOUND", "User not found.");
      if (target.normalized_email === OWNER_ADMIN_EMAIL)
        throw new PlatformError(
          403,
          "OWNER_PROTECTED",
          "The canonical owner cannot be blocked.",
        );
      const reason = textValue(req.body.reason, "Reason", 3, 500);
      await transaction(async (client) => {
        await client.query(
          "INSERT INTO access_control(normalized_email,blocked,reason,blocked_by) VALUES($1,true,$2,$3) ON CONFLICT(normalized_email) DO UPDATE SET blocked=true,reason=excluded.reason,blocked_by=excluded.blocked_by,blocked_at=now(),updated_at=now()",
          [target.normalized_email, reason, s.uid],
        );
        await client.query(
          "UPDATE login_sessions SET ended_at=now() WHERE owner_id=$1 AND ended_at IS NULL",
          [req.params.id],
        );
      });
      await audit(
        req,
        s.uid,
        "user_blocked",
        "user",
        String(req.params.id),
        undefined,
        { reason },
      );
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  },
);
router.post(
  "/admin/users/:id/unblock",
  requireRole(["owner"]),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const target = (
        await query<{ normalized_email: string }>(
          "SELECT normalized_email FROM users WHERE uid=$1",
          [req.params.id],
        )
      ).rows[0];
      if (!target) throw new PlatformError(404, "NOT_FOUND", "User not found.");
      await query(
        "UPDATE access_control SET blocked=false,updated_at=now() WHERE normalized_email=$1",
        [target.normalized_email],
      );
      await audit(req, s.uid, "user_unblocked", "user", String(req.params.id));
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  },
);
router.delete(
  "/admin/users/:id",
  requireRole(["owner"]),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const target = (
        await query<{ normalized_email: string }>(
          "SELECT normalized_email FROM users WHERE uid=$1",
          [req.params.id],
        )
      ).rows[0];
      if (!target) throw new PlatformError(404, "NOT_FOUND", "User not found.");
      if (target.normalized_email === OWNER_ADMIN_EMAIL)
        throw new PlatformError(
          403,
          "OWNER_PROTECTED",
          "The canonical owner cannot be deleted.",
        );
      await audit(req, s.uid, "user_deleted", "user", String(req.params.id));
      await query("DELETE FROM users WHERE uid=$1", [req.params.id]);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  },
);
router.post(
  "/admin/administrators",
  requireRole(["owner"]),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const email = emailValue(req.body.email);
      if (email === OWNER_ADMIN_EMAIL)
        throw new PlatformError(
          400,
          "OWNER_DERIVED",
          "Owner access is derived and cannot be assigned.",
        );
      const role =
        req.body.role === "restricted_admin" ? "restricted_admin" : "admin";
      await query(
        "INSERT INTO administrators(normalized_email,internal_role,created_by) VALUES($1,$2,$3) ON CONFLICT(normalized_email) DO UPDATE SET internal_role=excluded.internal_role,active=true,updated_at=now()",
        [email, role, s.uid],
      );
      await audit(
        req,
        s.uid,
        "administrator_assigned",
        "administrator",
        email,
        undefined,
        { role },
      );
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  },
);
router.delete(
  "/admin/administrators/:email",
  requireRole(["owner"]),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const email = emailValue(req.params.email);
      if (email === OWNER_ADMIN_EMAIL)
        throw new PlatformError(
          403,
          "OWNER_PROTECTED",
          "The canonical owner role cannot be removed.",
        );
      await query(
        "UPDATE administrators SET active=false,updated_at=now() WHERE normalized_email=$1",
        [email],
      );
      await audit(req, s.uid, "administrator_removed", "administrator", email);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  },
);
router.get(
  "/admin/support",
  requireRole(["owner", "admin", "restricted_admin"]),
  async (_req, res, next) => {
    try {
      const result = await query(
        `SELECT s.id,s.subject,s.message,s.status,s.admin_notes,s.created_at,u.email,u.display_name FROM support_messages s JOIN users u ON u.uid=s.owner_id ORDER BY s.created_at DESC LIMIT 500`,
      );
      res.json(result.rows);
    } catch (error) {
      next(error);
    }
  },
);
router.patch(
  "/admin/support/:id",
  requireRole(["owner", "admin", "restricted_admin"]),
  async (req, res, next) => {
    try {
      const s = sessionFrom(res);
      const status = ["open", "in_progress", "closed"].includes(req.body.status)
        ? req.body.status
        : "open";
      await query(
        "UPDATE support_messages SET status=$1,admin_notes=$2,assigned_to=$3,updated_at=now() WHERE id=$4",
        [
          status,
          typeof req.body.adminNotes === "string"
            ? req.body.adminNotes.slice(0, 5000)
            : null,
          s.uid,
          req.params.id,
        ],
      );
      await audit(
        req,
        s.uid,
        "support_updated",
        "support",
        String(req.params.id),
      );
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  },
);
router.get("/admin/audit", requireRole(["owner"]), async (_req, res, next) => {
  try {
    const result = await query(
      "SELECT id,actor_id,action,target_type,target_id,before_state,after_state,ip_address,created_at FROM audit_logs ORDER BY created_at DESC LIMIT 1000",
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});
router.get("/admin/network", requireRole(["owner"]), async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 250, 1000);
    const result = await query(
      `SELECT n.id,n.owner_id,u.email,n.session_id,n.event_type,n.ip_address,n.user_agent,n.country_code,n.region,n.city,n.latitude,n.longitude,n.success,n.details,n.occurred_at FROM network_access_logs n LEFT JOIN users u ON u.uid=n.owner_id ORDER BY n.occurred_at DESC LIMIT $1`,
      [limit],
    );
    res.json({
      notice:
        "Locations are approximate and depend on hosting-network headers.",
      events: result.rows,
    });
  } catch (error) {
    next(error);
  }
});

export default router;
