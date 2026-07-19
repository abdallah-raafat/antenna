export type Plan = "free" | "basic" | "pro";
export type InternalRole = "owner" | "admin" | "restricted_admin" | "user";

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

// The permanent owner identity has one authoritative definition. It is not an
// editable database field or a client-side claim.
export const OWNER_ADMIN_EMAIL = normalizeEmail("abdallahrafat123123@gmail.com");

export const SESSION_COOKIE = "spark_session";
export const SESSION_TTL_DAYS = 30;
export const MAX_GROUP_MEMBERS = 50;
export const MAX_RECORD_BYTES = 2 * 1024 * 1024;

export const PLAN_RANK: Record<Plan, number> = {
  free: 0,
  basic: 1,
  pro: 2,
};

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
  { id: "free" as const, name: "Free", monthlyPriceUsd: 0, description: "Core simulation access" },
  { id: "basic" as const, name: "Basic", monthlyPriceUsd: 10, description: "Cloud saves, history, and advanced analysis" },
  { id: "pro" as const, name: "Pro", monthlyPriceUsd: 25, description: "Reports, collaboration, messaging, and every simulator capability" },
];

export function publicRole(role: InternalRole): "Owner" | "Administrator" | "User" {
  if (role === "owner") return "Owner";
  if (role === "admin" || role === "restricted_admin") return "Administrator";
  return "User";
}
