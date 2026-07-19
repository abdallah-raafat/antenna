import { randomBytes } from "node:crypto";
import { access, readFile, writeFile } from "node:fs/promises";

const envPath = new URL("../.env", import.meta.url);
try {
  await access(envPath);
  const current = await readFile(envPath, "utf8");
  if (current.trim()) {
    process.stdout.write("Existing .env preserved.\n");
    process.exit(0);
  }
} catch {
  // A new private environment file will be generated below.
}

const password = randomBytes(32).toString("base64url");
const contents = `# Generated locally. Never commit this file.\nPOSTGRES_DB=antenna\nPOSTGRES_USER=antenna\nPOSTGRES_PASSWORD=${password}\nPORT=3000\nPUBLIC_APP_URL=http://localhost:3000\nDATABASE_SSL=false\n\n# Add production identity/email credentials before public launch.\nGOOGLE_CLIENT_ID=\nTURNSTILE_SITE_KEY=\nTURNSTILE_SECRET_KEY=\nRESEND_API_KEY=\nEMAIL_FROM=\n`;
await writeFile(envPath, contents, { mode: 0o600 });
process.stdout.write("Created private .env with a random database password.\nRun: pnpm self-host:up\n");
