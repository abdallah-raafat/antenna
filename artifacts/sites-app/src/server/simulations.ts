import {
  ApiError,
  all,
  bindings,
  bodyJson,
  database,
  first,
  json,
  newId,
  now,
  pageLimit,
  parseJson,
  run,
} from "./core";
import { activity, requirePlan, requireSession } from "./auth";
import { generatePlannerReport } from "./planner-report";

type SimulationRow = {
  id: string;
  owner_id: string;
  stage: number;
  source_run_id: string | null;
  processed_map_key: string | null;
  mask_key: string | null;
  result_key: string | null;
  metadata: string;
  params: string;
  created_at: string;
  execution_time_ms: number;
};

function response(value: unknown, status: number, headers: Headers): Response {
  return json(value, status, headers);
}

function matches(parts: string[], ...expected: string[]): boolean {
  return (
    parts.length === expected.length &&
    expected.every(
      (value, index) => value.startsWith(":") || value === parts[index],
    )
  );
}

async function objectDataUrl(
  key: string | null,
  fallbackType = "image/png",
): Promise<string | null> {
  if (!key) return null;
  const object = await bindings().FILES.getWithMetadata<{ contentType?: string }>(key, "arrayBuffer");
  if (!object.value) return null;
  const bytes = new Uint8Array(object.value);
  let binary = "";
  const block = 0x8000;
  for (let index = 0; index < bytes.length; index += block)
    binary += String.fromCharCode(...bytes.subarray(index, index + block));
  return `data:${object.metadata?.contentType ?? fallbackType};base64,${btoa(binary)}`;
}

function fileField(
  form: FormData,
  name: string,
  maximum = 8 * 1024 * 1024,
): File {
  const value = form.get(name);
  if (!(value instanceof File) || value.size <= 0)
    throw new ApiError(400, "FILE_REQUIRED", `${name} is required.`);
  if (value.size > maximum)
    throw new ApiError(413, "FILE_TOO_LARGE", `${name} is too large.`);
  if (!value.type.startsWith("image/"))
    throw new ApiError(415, "UNSUPPORTED_FILE", `${name} must be an image.`);
  return value;
}

function jsonField(
  form: FormData,
  name: string,
  maximum = 500_000,
): Record<string, unknown> {
  const raw = form.get(name);
  if (typeof raw !== "string" || raw.length > maximum)
    throw new ApiError(400, "INVALID_METADATA", `${name} is invalid.`);
  const value = parseJson<Record<string, unknown>>(raw, {});
  if (!value || Array.isArray(value))
    throw new ApiError(400, "INVALID_METADATA", `${name} is invalid.`);
  return value;
}

function stage0Payload(
  row: SimulationRow,
  metadata: Record<string, unknown>,
  processedMapImageBase64: string,
  binaryMaskImageBase64: string,
) {
  return {
    runId: row.id,
    createdAt: row.created_at,
    executionTimeMs: row.execution_time_ms,
    processedMapImageBase64,
    binaryMaskImageBase64,
    metadata,
  };
}

function stage1Payload(
  row: SimulationRow,
  metadata: Record<string, unknown>,
  heatmapImageBase64: string,
) {
  const { quantizedField: _field, ...publicMetadata } = metadata;
  return {
    runId: row.id,
    createdAt: row.created_at,
    executionTimeMs: row.execution_time_ms,
    heatmapImageBase64,
    ...publicMetadata,
  };
}

export async function handleSimulations(
  request: Request,
  parts: string[],
): Promise<Response> {
  const db = await database();
  const headers = new Headers();
  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  const session = await requireSession(request, headers);

  if (method === "POST" && matches(parts, "stage3", "report")) {
    const body = await bodyJson(request);
    const result = await generatePlannerReport(body);
    await activity(
      session.uid,
      "simulation_ai_report",
      "simulation_report",
      newId(),
      "Generated an AI-assisted RF deployment report",
      { generatedBy: result.generatedBy, nodeCount: result.facts.totals.nodeCount },
    );
    return response(result, 200, headers);
  }

  if (method === "POST" && matches(parts, "stage0", "runs")) {
    const form = await request.formData();
    const processed = fileField(form, "processedMap");
    const mask = fileField(form, "binaryMask");
    const metadata = jsonField(form, "metadata");
    const id = newId();
    const timestamp = now();
    const processedKey = `users/${session.uid}/simulations/${id}/processed-map.png`;
    const maskKey = `users/${session.uid}/simulations/${id}/binary-mask.png`;
    await Promise.all([
      bindings().FILES.put(processedKey, processed.stream(), {
        metadata: {
          contentType: processed.type || "image/png",
          ownerId: session.uid,
          runId: id,
          kind: "processed-map",
        },
      }),
      bindings().FILES.put(maskKey, mask.stream(), {
        metadata: {
          contentType: mask.type || "image/png",
          ownerId: session.uid,
          runId: id,
          kind: "binary-mask",
        },
      }),
    ]);
    const executionTime = Math.max(
      0,
      Math.min(Number(form.get("executionTimeMs")) || 0, 10 * 60_000),
    );
    await run(
      db,
      "INSERT INTO simulation_runs(id,owner_id,stage,processed_map_key,mask_key,metadata,created_at,execution_time_ms) VALUES(?,?,0,?,?,?,?,?)",
      [
        id,
        session.uid,
        processedKey,
        maskKey,
        JSON.stringify(metadata),
        timestamp,
        executionTime,
      ],
    );
    await activity(
      session.uid,
      "simulation_stage0",
      "simulation_run",
      id,
      "Processed an antenna map",
      metadata,
    );
    return response(
      stage0Payload(
        {
          id,
          owner_id: session.uid,
          stage: 0,
          source_run_id: null,
          processed_map_key: processedKey,
          mask_key: maskKey,
          result_key: null,
          metadata: JSON.stringify(metadata),
          params: "{}",
          created_at: timestamp,
          execution_time_ms: executionTime,
        },
        metadata,
        (await objectDataUrl(processedKey)) as string,
        (await objectDataUrl(maskKey)) as string,
      ),
      201,
      headers,
    );
  }

  if (method === "GET" && matches(parts, "stage0", "runs")) {
    const rows = await all<SimulationRow>(
      db,
      "SELECT * FROM simulation_runs WHERE owner_id=? AND stage=0 ORDER BY created_at DESC LIMIT ?",
      [session.uid, pageLimit(url, 50, 100)],
    );
    return response(
      rows.map((row) => ({
        runId: row.id,
        createdAt: row.created_at,
        executionTimeMs: row.execution_time_ms,
        metadata: parseJson(row.metadata, {}),
      })),
      200,
      headers,
    );
  }

  if (method === "GET" && matches(parts, "stage0", "runs", ":id")) {
    const row = await first<SimulationRow>(
      db,
      "SELECT * FROM simulation_runs WHERE id=? AND owner_id=? AND stage=0",
      [parts[2], session.uid],
    );
    if (!row) throw new ApiError(404, "NOT_FOUND", "Stage 0 run not found.");
    const [processed, mask] = await Promise.all([
      objectDataUrl(row.processed_map_key),
      objectDataUrl(row.mask_key),
    ]);
    if (!processed || !mask)
      throw new ApiError(
        404,
        "RUN_FILES_MISSING",
        "The saved map files are missing.",
      );
    return response(
      stage0Payload(row, parseJson(row.metadata, {}), processed, mask),
      200,
      headers,
    );
  }

  if (method === "POST" && matches(parts, "stage1", "runs")) {
    const form = await request.formData();
    const heatmap = fileField(form, "heatmap");
    const metadata = jsonField(form, "metadata");
    const sourceRunId =
      typeof form.get("stage0RunId") === "string" && form.get("stage0RunId")
        ? String(form.get("stage0RunId"))
        : null;
    if (
      sourceRunId &&
      !(await first(
        db,
        "SELECT 1 AS found FROM simulation_runs WHERE id=? AND owner_id=? AND stage=0",
        [sourceRunId, session.uid],
      ))
    )
      throw new ApiError(
        400,
        "SOURCE_RUN_NOT_FOUND",
        "The selected Stage 0 run does not exist.",
      );
    const id = newId();
    const timestamp = now();
    const resultKey = `users/${session.uid}/simulations/${id}/coverage-heatmap.png`;
    const executionTime = Math.max(
      0,
      Math.min(Number(form.get("executionTimeMs")) || 0, 10 * 60_000),
    );
    await bindings().FILES.put(resultKey, heatmap.stream(), {
      metadata: {
        contentType: heatmap.type || "image/png",
        ownerId: session.uid,
        runId: id,
        kind: "coverage-heatmap",
      },
    });
    await run(
      db,
      "INSERT INTO simulation_runs(id,owner_id,stage,source_run_id,result_key,metadata,params,created_at,execution_time_ms) VALUES(?,?,1,?,?,?,?,?,?)",
      [
        id,
        session.uid,
        sourceRunId,
        resultKey,
        JSON.stringify(metadata),
        JSON.stringify(metadata.params ?? {}),
        timestamp,
        executionTime,
      ],
    );
    await activity(
      session.uid,
      "simulation_stage1",
      "simulation_run",
      id,
      "Generated antenna coverage",
      { sourceRunId },
    );
    return response(
      stage1Payload(
        {
          id,
          owner_id: session.uid,
          stage: 1,
          source_run_id: sourceRunId,
          processed_map_key: null,
          mask_key: null,
          result_key: resultKey,
          metadata: JSON.stringify(metadata),
          params: JSON.stringify(metadata.params ?? {}),
          created_at: timestamp,
          execution_time_ms: executionTime,
        },
        metadata,
        (await objectDataUrl(resultKey)) as string,
      ),
      201,
      headers,
    );
  }

  if (method === "GET" && matches(parts, "stage1", "runs")) {
    const rows = await all<SimulationRow>(
      db,
      "SELECT * FROM simulation_runs WHERE owner_id=? AND stage=1 ORDER BY created_at DESC LIMIT ?",
      [session.uid, pageLimit(url, 50, 100)],
    );
    return response(
      rows.map((row) => {
        const metadata = parseJson<Record<string, unknown>>(row.metadata, {});
        return {
          runId: row.id,
          createdAt: row.created_at,
          gridRows: metadata.gridRows,
          gridCols: metadata.gridCols,
          peakDb: metadata.peakDb,
          executionTimeMs: row.execution_time_ms,
        };
      }),
      200,
      headers,
    );
  }

  if (method === "GET" && matches(parts, "stage1", "runs", ":id")) {
    const row = await first<SimulationRow>(
      db,
      "SELECT * FROM simulation_runs WHERE id=? AND owner_id=? AND stage=1",
      [parts[2], session.uid],
    );
    if (!row) throw new ApiError(404, "NOT_FOUND", "Stage 1 run not found.");
    const image = await objectDataUrl(row.result_key);
    if (!image)
      throw new ApiError(
        404,
        "RUN_FILES_MISSING",
        "The saved heatmap is missing.",
      );
    return response(
      stage1Payload(row, parseJson(row.metadata, {}), image),
      200,
      headers,
    );
  }

  if (method === "POST" && matches(parts, "stage2", "runs")) {
    requirePlan(session, "basic");
    const body = await bodyJson(request);
    const stage1RunId = String(body.stage1RunId ?? "");
    const source = await first<SimulationRow>(
      db,
      "SELECT * FROM simulation_runs WHERE id=? AND owner_id=? AND stage=1",
      [stage1RunId, session.uid],
    );
    if (!source)
      throw new ApiError(
        404,
        "SOURCE_RUN_NOT_FOUND",
        "The Stage 1 run does not exist.",
      );
    const stage1 = parseJson<Record<string, any>>(source.metadata, {});
    const field =
      typeof stage1.quantizedField === "string"
        ? Uint8Array.from(atob(stage1.quantizedField), (char) =>
            char.charCodeAt(0),
          )
        : new Uint8Array();
    const rows = Math.max(1, Number(stage1.gridRows) || 1);
    const cols = Math.max(1, Number(stage1.gridCols) || 1);
    const threshold = 85;
    const deadIndices: number[] = [];
    for (let index = 0; index < field.length; index += 1)
      if (field[index] < threshold) deadIndices.push(index);
    const candidates: Array<{ x: number; y: number; score: number }> = [];
    const stride = Math.max(8, Math.floor(Math.sqrt(rows * cols) / 8));
    for (let y = Math.floor(stride / 2); y < rows; y += stride)
      for (let x = Math.floor(stride / 2); x < cols; x += stride) {
        let score = 0;
        for (
          let yy = Math.max(0, y - stride);
          yy < Math.min(rows, y + stride);
          yy += 1
        )
          for (
            let xx = Math.max(0, x - stride);
            xx < Math.min(cols, x + stride);
            xx += 1
          )
            if ((field[yy * cols + xx] ?? 255) < threshold) score += 1;
        if (score > 0) candidates.push({ x, y, score });
      }
    candidates.sort((a, b) => b.score - a.score);
    const id = newId();
    const timestamp = now();
    const metadata = {
      stage1RunId,
      deadZoneFraction: field.length ? deadIndices.length / field.length : 0,
      thresholdQuantized: threshold,
      candidates: candidates.slice(0, 24),
      gridRows: rows,
      gridCols: cols,
    };
    await run(
      db,
      "INSERT INTO simulation_runs(id,owner_id,stage,source_run_id,metadata,created_at,execution_time_ms) VALUES(?,?,2,?,?,?,0)",
      [id, session.uid, stage1RunId, JSON.stringify(metadata), timestamp],
    );
    await activity(
      session.uid,
      "simulation_stage2",
      "simulation_run",
      id,
      "Analyzed dead zones and candidate nodes",
    );
    return response(
      { runId: id, createdAt: timestamp, ...metadata },
      201,
      headers,
    );
  }

  if (method === "POST" && matches(parts, "stage3", "runs")) {
    requirePlan(session, "pro");
    const body = await bodyJson(request);
    const stage2RunId = String(body.stage2RunId ?? "");
    const maximum = Math.min(Math.max(Number(body.maxNodes) || 1, 1), 50);
    const source = await first<SimulationRow>(
      db,
      "SELECT * FROM simulation_runs WHERE id=? AND owner_id=? AND stage=2",
      [stage2RunId, session.uid],
    );
    if (!source)
      throw new ApiError(
        404,
        "SOURCE_RUN_NOT_FOUND",
        "The Stage 2 run does not exist.",
      );
    const stage2 = parseJson<Record<string, any>>(source.metadata, {});
    const candidates = Array.isArray(stage2.candidates)
      ? stage2.candidates
      : [];
    const selected = candidates.slice(0, maximum);
    const possible = candidates.reduce(
      (sum: number, item: any) => sum + (Number(item.score) || 0),
      0,
    );
    const selectedScore = selected.reduce(
      (sum: number, item: any) => sum + (Number(item.score) || 0),
      0,
    );
    const id = newId();
    const timestamp = now();
    const metadata = {
      stage2RunId,
      maxNodes: maximum,
      selected,
      coverageScore: possible ? selectedScore / possible : 0,
    };
    await run(
      db,
      "INSERT INTO simulation_runs(id,owner_id,stage,source_run_id,metadata,created_at,execution_time_ms) VALUES(?,?,3,?,?,?,0)",
      [id, session.uid, stage2RunId, JSON.stringify(metadata), timestamp],
    );
    await activity(
      session.uid,
      "simulation_stage3",
      "simulation_run",
      id,
      "Optimized the antenna node budget",
    );
    return response(
      { runId: id, createdAt: timestamp, ...metadata },
      201,
      headers,
    );
  }

  throw new ApiError(404, "NOT_FOUND", "Simulation API route not found.");
}
