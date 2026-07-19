import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sitesRoot = path.join(repositoryRoot, "artifacts", "sites-app");

function runNode(script, args, cwd) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    env: process.env,
    stdio: "inherit",
  });

  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

runNode(
  path.join(repositoryRoot, "node_modules", "typescript", "bin", "tsc"),
  ["-p", path.join(sitesRoot, "tsconfig.json"), "--noEmit"],
  repositoryRoot,
);

runNode(
  path.join(sitesRoot, "node_modules", "vinext", "dist", "cli.js"),
  ["build"],
  sitesRoot,
);

