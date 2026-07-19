import path from "path";
import { fileURLToPath } from "url";

// This file is bundled (by esbuild) into a single artifacts/api-server/dist/index.mjs
// at runtime, so import.meta.url always resolves inside .../api-server/dist.
// Go up one level to get the package root.
const packageRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

export const ENGINE_DIR = path.join(packageRoot, "engine");
export const RUNS_DIR = path.join(packageRoot, "data", "runs");
