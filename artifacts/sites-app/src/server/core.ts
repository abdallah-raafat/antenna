import { env } from "cloudflare:workers";
import { ensureSchema } from "./schema";

export interface SiteBindings {
  DB: D1Database;
  FILES: KVNamespace;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  GOOGLE_CLIENT_ID?: string;
  OWNER_SETUP_CODE?: string;
  PASSWORD_PEPPER?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  PUBLIC_APP_URL?: string;
}

export const OWNER_ADMIN_EMAIL = "abdallahrafat123123@gmail.com";
export type Plan = "free" | "basic" | "pro";
export type InternalRole = "owner" | "admin" | "restricted_admin" | "user";

export const PLAN_FEATURES = {
  free: {
    coreAccess: true,
    expandedCatalog: false,
    fullCatalog: false,
    aiTools: false,
    advancedAnalysis: false,
    cloudSave: false,
    activityHistory: false,
    reportExport: false,
    collaboration: false,
  },
  basic: {
    coreAccess: true,
    expandedCatalog: true,
    fullCatalog: false,
    aiTools: false,
    advancedAnalysis: true,
    cloudSave: true,
    activityHistory: true,
    reportExport: false,
    collaboration: false,
  },
  pro: {
    coreAccess: true,
    expandedCatalog: true,
    fullCatalog: true,
    aiTools: false,
    advancedAnalysis: true,
    cloudSave: true,
    activityHistory: true,
    reportExport: true,
    collaboration: true,
  },
} as const;

export const PLAN_CATALOG = [
  {
    id: "free",
    name: "Free",
    monthlyPriceUsd: 0,
    description: "Core simulation access",
  },
  {
    id: "basic",
    name: "Basic",
    monthlyPriceUsd: 10,
    description: "Cloud saves, history, and advanced analysis",
  },
  {
    id: "pro",
    name: "Pro",
    monthlyPriceUsd: 25,
    description:
      "Reports, collaboration, messaging, and every simulator capability",
  },
] as const;

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function bindings(): SiteBindings {
  return env as unknown as SiteBindings;
}

export async function database(): Promise<D1Database> {
  const db = bindings().DB;
  if (!db)
    throw new ApiError(
      503,
      "STORAGE_NOT_READY",
      "The site database binding is not available yet.",
    );
  await ensureSchema(db);
  return db;
}

export function now(): string {
  return new Date().toISOString();
}
export function newId(): string {
  return crypto.randomUUID();
}
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}
export function pairKey(a: string, b: string): string {
  return [a, b].sort().join(":");
}
export function publicRole(
  role: InternalRole,
): "Owner" | "Administrator" | "User" {
  return role === "owner"
    ? "Owner"
    : role === "user"
      ? "User"
      : "Administrator";
}

export async function first<T>(
  db: D1Database,
  sql: string,
  values: unknown[] = [],
): Promise<T | null> {
  return (
    (await db
      .prepare(sql)
      .bind(...values)
      .first<T>()) ?? null
  );
}

export async function all<T>(
  db: D1Database,
  sql: string,
  values: unknown[] = [],
): Promise<T[]> {
  const result = await db
    .prepare(sql)
    .bind(...values)
    .all<T>();
  return result.results ?? [];
}

export async function run(
  db: D1Database,
  sql: string,
  values: unknown[] = [],
): Promise<D1Result> {
  return db
    .prepare(sql)
    .bind(...values)
    .run();
}

export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string") return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function json(
  value: unknown,
  status = 200,
  extraHeaders?: HeadersInit,
): Response {
  const headers = new Headers(extraHeaders);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  return new Response(JSON.stringify(value), { status, headers });
}

export function errorResponse(error: unknown): Response {
  if (
    error instanceof ApiError ||
    (typeof error === "object" &&
      error !== null &&
      "status" in error &&
      "code" in error &&
      "message" in error &&
      Number.isInteger(Number(error.status)) &&
      Number(error.status) >= 400 &&
      Number(error.status) <= 599 &&
      typeof error.code === "string" &&
      /^[A-Z0-9_]{2,80}$/.test(error.code) &&
      typeof error.message === "string")
  ) {
    const known = error as { status: number; code: string; message: string };
    return json(
      { error: { code: known.code, message: known.message } },
      known.status,
    );
  }
  console.error(
    "Unhandled antenna API error",
    error instanceof Error
      ? { name: error.name, message: error.message }
      : { type: typeof error },
  );
  return json(
    { error: { code: "INTERNAL_ERROR", message: "Something went wrong." } },
    500,
  );
}

export async function bodyJson(
  request: Request,
): Promise<Record<string, unknown>> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.includes("application/json"))
    throw new ApiError(415, "JSON_REQUIRED", "Send this request as JSON.");
  const value = await request.json().catch(() => null);
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new ApiError(400, "INVALID_BODY", "Enter valid request data.");
  return value as Record<string, unknown>;
}

export function textValue(
  value: unknown,
  name: string,
  min = 1,
  max = 5000,
): string {
  if (typeof value !== "string")
    throw new ApiError(400, "VALIDATION_ERROR", `${name} is required.`);
  const clean = value.trim();
  if (clean.length < min || clean.length > max)
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `${name} must be between ${min} and ${max} characters.`,
    );
  return clean;
}

export function emailValue(value: unknown): string {
  const email = normalizeEmail(textValue(value, "Email", 3, 320));
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new ApiError(400, "INVALID_EMAIL", "Enter a valid email address.");
  return email;
}

export function pageLimit(url: URL, defaultValue = 50, maximum = 100): number {
  const value = Number(url.searchParams.get("limit") ?? defaultValue);
  return Number.isFinite(value)
    ? Math.min(Math.max(Math.floor(value), 1), maximum)
    : defaultValue;
}
