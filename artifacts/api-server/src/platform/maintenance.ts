import { query } from "./database";
import { logger } from "../lib/logger";

function days(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

export async function runDataMaintenance(): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  const policies = [
    ["DELETE FROM login_sessions WHERE COALESCE(ended_at,expires_at) < now() - ($1 * interval '1 day')", days("SESSION_RETENTION_DAYS", 90)],
    ["DELETE FROM network_access_logs WHERE occurred_at < now() - ($1 * interval '1 day')", days("NETWORK_RETENTION_DAYS", 30)],
    ["DELETE FROM activity_history WHERE created_at < now() - ($1 * interval '1 day')", days("ACTIVITY_RETENTION_DAYS", 365)],
    ["DELETE FROM notifications WHERE created_at < now() - ($1 * interval '1 day')", days("NOTIFICATION_RETENTION_DAYS", 90)],
    ["DELETE FROM support_messages WHERE status='closed' AND updated_at < now() - ($1 * interval '1 day')", days("SUPPORT_RETENTION_DAYS", 730)],
    ["DELETE FROM audit_logs WHERE created_at < now() - ($1 * interval '1 day')", days("AUDIT_RETENTION_DAYS", 1095)],
    ["DELETE FROM auth_tokens WHERE expires_at < now() - ($1 * interval '1 day')", 1],
    ["DELETE FROM idempotency_keys WHERE created_at < now() - ($1 * interval '1 day')", 1],
  ] as const;
  for (const [statement, retention] of policies) await query(statement, [retention]);
}

export function scheduleDataMaintenance(): void {
  void runDataMaintenance().catch((error) => logger.warn({ error }, "Data-retention maintenance failed"));
  const timer = setInterval(() => void runDataMaintenance().catch((error) => logger.warn({ error }, "Data-retention maintenance failed")), 24 * 60 * 60 * 1000);
  timer.unref();
}
