import { readFile, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required to run database migrations.");
}

const base = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");
const files = (await readdir(base)).filter((file) => file.endsWith(".sql")).sort();
const pool = new pg.Pool({
  connectionString: databaseUrl,
  ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : false,
});

const client = await pool.connect();
try {
  await client.query("SELECT pg_advisory_lock($1)", [83719461]);
  await client.query(`CREATE TABLE IF NOT EXISTS platform_migrations (
    filename text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  for (const filename of files) {
    const done = await client.query("SELECT 1 FROM platform_migrations WHERE filename = $1", [filename]);
    if (done.rowCount) continue;
    const sql = await readFile(join(base, filename), "utf8");
    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query("INSERT INTO platform_migrations(filename) VALUES ($1)", [filename]);
      await client.query("COMMIT");
      process.stdout.write(`Applied ${filename}\n`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  }
} finally {
  await client.query("SELECT pg_advisory_unlock($1)", [83719461]).catch(() => undefined);
  client.release();
  await pool.end();
}
