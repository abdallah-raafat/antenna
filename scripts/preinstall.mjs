import { rm } from "node:fs/promises";

if (!process.env.npm_config_user_agent?.startsWith("pnpm/")) {
  throw new Error("This workspace uses pnpm. Run `corepack enable` and then `pnpm install`.");
}

await Promise.all([
  rm("package-lock.json", { force: true }),
  rm("yarn.lock", { force: true }),
]);
