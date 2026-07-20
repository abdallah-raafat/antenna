import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const here = dirname(fileURLToPath(import.meta.url));
const sites = join(here, "..", "..", "..", "sites-app", "src", "server");
const core = await readFile(join(sites, "core.ts"), "utf8");
const auth = await readFile(join(sites, "auth.ts"), "utf8");
const platform = await readFile(join(sites, "platform.ts"), "utf8");
const schema = await readFile(join(sites, "schema.ts"), "utf8");
const simulations = await readFile(join(sites, "simulations.ts"), "utf8");

test("Sites derives permanent owner access only from the verified canonical email", () => {
  assert.equal((core.match(/abdallahrafat123123@gmail\.com/g) ?? []).length, 1);
  assert.match(
    auth,
    /user\.email_verified === 1 && user\.normalized_email === OWNER_ADMIN_EMAIL/,
  );
  assert.match(platform, /OWNER_PROTECTED/);
});

test("Cloudflare deployment uses Google identity, hashed sessions, and secure cookies", () => {
  assert.doesNotMatch(auth, /oai-authenticated-user-email/);
  assert.match(platform, /oauth2\.googleapis\.com\/tokeninfo/);
  assert.match(auth, /PBKDF2/);
  assert.match(auth, /PASSWORD_PEPPER/);
  assert.match(auth, /pbkdf2-sha256-peppered/);
  assert.match(auth, /crypto\.subtle\.digest\([\s\S]{0,30}"SHA-256"/);
  assert.match(auth, /HttpOnly; Secure; SameSite=Lax/);
});

test("Password registration is reserved for owner recovery and Google creates users", () => {
  assert.match(core, /OWNER_SETUP_CODE\?: string/);
  assert.match(platform, /OWNER_SETUP_REQUIRED/);
  assert.match(platform, /secureTokenEquals\(suppliedCode, expectedCode\)/);
  assert.match(platform, /isOwnerRegistration \? 1 : 0/);
  assert.match(auth, /if \(!session\.emailVerified\)/);
  assert.match(platform, /"GOOGLE_SIGNUP_REQUIRED"/);
  assert.match(platform, /oauth2\.googleapis\.com\/tokeninfo/);
  assert.match(platform, /profile\.email_verified !== "true"/);
  assert.doesNotMatch(
    platform.match(
      /matches\(parts, "auth", "register"\)[\s\S]*?matches\(parts, "auth", "login"\)/,
    )?.[0] ?? "",
    /INSERT INTO email_directory/,
  );
});

test("Google-created accounts can set one initial local password", () => {
  assert.match(auth, /hasPassword: Boolean\(user\.password_hash\)/);
  assert.match(platform, /"account", "initial-password"/);
  assert.match(platform, /"PASSWORD_ALREADY_SET"/);
  assert.match(platform, /initial_password_set/);
  assert.match(platform, /provider_ids=CASE[\s\S]{0,200}google/);
});

test("Password changes require a single-use email confirmation token", () => {
  assert.match(schema, /'reset_password'/);
  assert.match(platform, /"account", "password-change", "request"/);
  assert.match(platform, /"auth", "password-change", "confirm"/);
  assert.match(platform, /purpose='reset_password'/);
  assert.match(platform, /UPDATE login_sessions SET ended_at=/);
  assert.doesNotMatch(platform, /"account", "set-password"/);
});

test("Administrator assignment binds every SQL placeholder", () => {
  assert.match(
    platform,
    /INSERT INTO administrators[^\n]+VALUES\(\?,\?,1,\?,\?,\?,\?\)/,
  );
  assert.match(platform, /"ACCOUNT_REQUIRED"/);
});

test("Sites database contains the required account and collaboration domains", () => {
  for (const table of [
    "users",
    "administrators",
    "access_control",
    "saved_records",
    "activity_history",
    "friend_requests",
    "friendships",
    "conversations",
    "conversation_messages",
    "shared_records",
    "notifications",
    "support_messages",
    "login_sessions",
    "network_access_logs",
    "audit_logs",
  ])
    assert.match(schema, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}`));
});

test("Sites includes every feature without paid tiers and still enforces roles", () => {
  assert.match(platform, /requirePlan\(session, "basic"\)/);
  assert.match(platform, /requirePlan\(session, "pro"\)/);
  assert.match(auth, /Every authenticated[\s\S]*complete feature set/);
  assert.match(core, /free:[\s\S]*fullCatalog: true[\s\S]*collaboration: true/);
  assert.match(platform, /requireRole\(session, \["owner"\]\)/);
  assert.match(platform, /requireRole\(session, \["owner", "admin"\]\)/);
  assert.match(platform, /restricted_admin/);
});

test("Sites removes subscriptions, prices, and invitation-code APIs", () => {
  assert.doesNotMatch(schema, /subscription_invitation/);
  assert.doesNotMatch(platform, /matches\(parts, "plans"/);
  assert.doesNotMatch(platform, /"admin", "invitations"/);
  assert.doesNotMatch(core, /monthlyPriceUsd|PLAN_CATALOG/);
});

test("Sites prevents directory listing and validates conversation membership", () => {
  assert.match(platform, /exact email|exact verified email/i);
  assert.match(platform, /conversation_members/);
  assert.match(platform, /You are not a member of this conversation/);
  assert.match(platform, /FRIENDS_ONLY/);
});

test("Sites persists large simulation output in object storage", () => {
  assert.match(simulations, /bindings\(\)\.FILES\.put/);
  assert.match(simulations, /bindings\(\)\.FILES\.get/);
  assert.match(simulations, /simulation_runs/);
  assert.match(simulations, /requirePlan\(session, "basic"\)/);
  assert.match(simulations, /requirePlan\(session, "pro"\)/);
});

test("Sites blocking, audit, and cleanup operations remain server-side", () => {
  assert.match(platform, /ACCOUNT_BLOCKED/);
  assert.match(platform, /audit\(request/);
  assert.match(platform, /cleanup/);
  assert.match(platform, /DELETE FROM network_access_logs/);
});
