import {
  ApiError,
  bindings,
  database,
  errorResponse,
  first,
  json,
} from "../../../src/server/core";
import { handlePlatform } from "../../../src/server/platform";
import { handleModelFile } from "../../../src/server/model-files";
import { handleSimulations } from "../../../src/server/simulations";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ path?: string[] }> | { path?: string[] } };

async function handler(request: Request, context: Context): Promise<Response> {
  try {
    const params = await context.params;
    const path = params.path ?? [];
    if (path[0] === "model-files")
      return await handleModelFile(request, path.slice(1));
    if (path[0] === "healthz") {
      const db = await database();
      await first<{ ok: number }>(db, "SELECT 1 AS ok");
      if (!bindings().FILES)
        throw new ApiError(
          503,
          "STORAGE_NOT_READY",
          "Object storage is not available yet.",
        );
      return json({ status: "ok", database: "d1", files: "r2" });
    }
    if (path[0] === "platform")
      return await handlePlatform(request, path.slice(1));
    if (/^stage[0-3]$/.test(path[0] ?? ""))
      return await handleSimulations(request, path);
    throw new ApiError(404, "NOT_FOUND", "API route not found.");
  } catch (error) {
    return errorResponse(error);
  }
}

export const GET = handler;
export const HEAD = handler;
export const POST = handler;
export const PATCH = handler;
export const PUT = handler;
export const DELETE = handler;
