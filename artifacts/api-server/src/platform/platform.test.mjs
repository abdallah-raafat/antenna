import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const here = dirname(fileURLToPath(import.meta.url));
const config = await readFile(join(here, "config.ts"), "utf8");
const security = await readFile(join(here, "security.ts"), "utf8");
const routes = await readFile(join(here, "routes.ts"), "utf8");
const sql = await readFile(join(here, "..", "..", "migrations", "0001_platform.sql"), "utf8");

test("canonical owner identity has one normalized default and immutable protections", () => {
  assert.equal((config.match(/abdallahrafat123123@gmail\.com/g) ?? []).length, 1);
  assert.match(config, /OWNER_ADMIN_EMAIL\s*=\s*normalizeEmail\("abdallahrafat123123@gmail\.com"\)/);
  assert.match(routes, /OWNER_EMAIL_IMMUTABLE/);
  assert.match(routes, /OWNER_PROTECTED/);
});

test("plan capabilities are server enforced and AI is not advertised", () => {
  assert.match(config, /free:\s*0[\s\S]*basic:\s*1[\s\S]*pro:\s*2/);
  assert.match(config, /aiTools:\s*false/g);
  assert.match(routes, /requirePlan\("basic"\)/);
  assert.match(routes, /requirePlan\("pro"\)/);
});

test("session and password security primitives use opaque hashes", () => {
  assert.match(security, /scrypt/);
  assert.match(security, /timingSafeEqual/);
  assert.match(security, /httpOnly:\s*true/);
  assert.match(security, /sameSite:\s*"lax"/);
  assert.match(security, /createHash\("sha256"\)/);
});

test("database model contains required domains and ownership cascades", () => {
  for (const table of ["users", "saved_records", "activity_history", "login_sessions", "network_access_logs", "friend_requests", "friendships", "conversations", "conversation_messages", "shared_records", "notifications", "support_messages", "audit_logs"]) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}`));
  }
  assert.match(sql, /REFERENCES users\(uid\) ON DELETE CASCADE/);
  assert.match(sql, /normalized_email text PRIMARY KEY/);
  assert.doesNotMatch(sql, /password\s+text/i);
});

test("open-page updates have an authenticated server-sent event channel", () => {
  assert.match(routes, /router\.get\("\/events"/);
  assert.match(routes, /text\/event-stream/);
});
