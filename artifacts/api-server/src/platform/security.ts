import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "crypto";
import { promisify } from "util";
import type { NextFunction, Request, Response } from "express";
import type { InternalRole, Plan } from "./config";
import { OWNER_ADMIN_EMAIL, PLAN_RANK, SESSION_COOKIE, normalizeEmail } from "./config";
import { PlatformError, query } from "./database";

const scrypt = promisify(scryptCallback);
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export interface PlatformSession {
  sessionId: string;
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
}

function parseCookies(header: string | undefined): Record<string, string> {
  if (!header) return {};
  return Object.fromEntries(
    header.split(";").map((part) => {
      const [key, ...rest] = part.trim().split("=");
      return [decodeURIComponent(key), decodeURIComponent(rest.join("="))];
    }),
  );
}

export function hashToken(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function createOpaqueToken(): string {
  return randomBytes(32).toString("base64url");
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt-v1$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [version, saltValue, hashValue] = encoded.split("$");
  if (version !== "scrypt-v1" || !saltValue || !hashValue) return false;
  const salt = Buffer.from(saltValue, "base64url");
  const expected = Buffer.from(hashValue, "base64url");
  const actual = (await scrypt(password, salt, expected.length)) as Buffer;
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: "/", sameSite: "lax" });
}

export function rateLimit(bucket: string, limit: number, windowMs: number) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const identity = resIdentity(req);
    const key = `${bucket}:${identity}`;
    const now = Date.now();
    const current = rateBuckets.get(key);
    if (!current || current.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (current.count >= limit) {
      next(new PlatformError(429, "RATE_LIMITED", "Too many attempts. Please wait and try again."));
      return;
    }
    current.count += 1;
    next();
  };
}

function resIdentity(req: Request): string {
  return req.ip || req.socket.remoteAddress || "unknown";
}

export async function verifyBotToken(token: unknown, remoteIp: string | undefined): Promise<void> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new PlatformError(503, "BOT_PROTECTION_NOT_CONFIGURED", "Sign-in protection is not configured yet.");
    }
    return;
  }
  if (typeof token !== "string" || !token) {
    throw new PlatformError(400, "BOT_CHECK_REQUIRED", "Please complete the security check.");
  }
  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.set("remoteip", remoteIp);
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body,
  });
  const result = (await response.json()) as { success?: boolean };
  if (!result.success) throw new PlatformError(403, "BOT_CHECK_FAILED", "Security verification failed.");
}

type SessionRow = {
  id: string;
  owner_id: string;
  email: string;
  normalized_email: string;
  display_name: string;
  email_verified: boolean;
  profile_complete: boolean;
  direct_plan: Plan | null;
  invitation_plan: Plan | null;
  invitation_active: boolean | null;
  admin_role: "admin" | "restricted_admin" | null;
  admin_active: boolean | null;
  blocked: boolean | null;
  block_reason: string | null;
};

export async function resolveSession(req: Request): Promise<PlatformSession | null> {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return null;
  const result = await query<SessionRow>(
    `SELECT s.id, s.owner_id, u.email, u.normalized_email, u.display_name,
            u.email_verified, u.profile_complete, u.direct_plan,
            r.plan AS invitation_plan, i.active AS invitation_active,
            a.internal_role AS admin_role, a.active AS admin_active,
            ac.blocked, ac.reason AS block_reason
       FROM login_sessions s
       JOIN users u ON u.uid = s.owner_id
       LEFT JOIN subscription_invitation_redemptions r ON r.user_id = u.uid
       LEFT JOIN subscription_invitations i ON i.code = r.code
       LEFT JOIN administrators a ON a.normalized_email = u.normalized_email
       LEFT JOIN access_control ac ON ac.normalized_email = u.normalized_email
      WHERE s.token_hash = $1 AND s.ended_at IS NULL
        AND s.expires_at > now()
      ORDER BY r.redeemed_at DESC NULLS LAST LIMIT 1`,
    [hashToken(token)],
  );
  const row = result.rows[0];
  if (!row) return null;
  const isOwner = row.email_verified && normalizeEmail(row.email) === OWNER_ADMIN_EMAIL;
  const role: InternalRole = isOwner
    ? "owner"
    : row.admin_active && row.admin_role
      ? row.admin_role
      : "user";
  const plan: Plan = isOwner
    ? "pro"
    : row.direct_plan ?? (row.invitation_active ? row.invitation_plan : null) ?? "free";
  return {
    sessionId: row.id,
    uid: row.owner_id,
    email: row.email,
    normalizedEmail: row.normalized_email,
    displayName: row.display_name,
    emailVerified: row.email_verified,
    profileComplete: row.profile_complete,
    role,
    plan,
    blocked: row.blocked === true,
    blockReason: row.block_reason,
  };
}

export async function requireSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const session = await resolveSession(req);
    if (!session) throw new PlatformError(401, "AUTH_REQUIRED", "Please sign in to continue.");
    if (!session.emailVerified) throw new PlatformError(403, "EMAIL_NOT_VERIFIED", "Verify your email to continue.");
    if (session.blocked) throw new PlatformError(403, "ACCOUNT_BLOCKED", session.blockReason || "This account is blocked.");
    res.locals.platformSession = session;
    next();
  } catch (error) {
    next(error);
  }
}

export function requirePlan(required: Plan) {
  return (req: Request, res: Response, next: NextFunction) => {
    const session = res.locals.platformSession as PlatformSession | undefined;
    if (!session || PLAN_RANK[session.plan] < PLAN_RANK[required]) {
      next(new PlatformError(403, "PLAN_INSUFFICIENT", `${required[0].toUpperCase()}${required.slice(1)} access is required.`));
      return;
    }
    next();
  };
}

export function requireRole(allowed: InternalRole[]) {
  return (_req: Request, res: Response, next: NextFunction) => {
    const session = res.locals.platformSession as PlatformSession | undefined;
    if (!session || !allowed.includes(session.role)) {
      next(new PlatformError(403, "PERMISSION_DENIED", "You do not have permission for this operation."));
      return;
    }
    next();
  };
}

export function sessionFrom(res: Response): PlatformSession {
  const value = res.locals.platformSession as PlatformSession | undefined;
  if (!value) throw new PlatformError(401, "AUTH_REQUIRED", "Please sign in to continue.");
  return value;
}
