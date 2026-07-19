import { spawn } from "child_process";
import fs from "fs/promises";
import path from "path";
import { ENGINE_DIR } from "../lib/paths";
import { logger } from "../lib/logger";

export interface Stage1FormFields {
  cellSizeMeters?: number;
  realWidthMeters?: number;
  frequencyMHz?: number;
  refractiveIndex?: number;
  absorptionCoeff?: number;
  sourceValue?: number;
  minDb?: number;
  pmlWidth?: number;
  pmlMaxLoss?: number;
  alpha3dBump?: number;
  sourceXPercent?: number;
  sourceYPercent?: number;
  cellBudget?: number;
}

export interface Stage1ResolvedParams {
  cellSizeMeters: number;
  frequencyMHz: number;
  refractiveIndex: number;
  absorptionCoeff: number;
  sourceValue: number;
  minDb: number;
  pmlWidth: number;
  pmlMaxLoss: number;
  alpha3dBump: number;
  sourceXPercent: number;
  sourceYPercent: number;
  cellBudget: number;
}

export interface Stage1EngineResult {
  gridRows: number;
  gridCols: number;
  executionTimeMs: number;
  peakDb: number;
  sourceX: number;
  sourceY: number;
  wasSourceSnapped: boolean;
  occupiedFraction: number;
  sourceMode: "stage0" | "raw";
  resolvedParams: Stage1ResolvedParams;
}

const PYTHON_BIN = "python3";
// Wall-clock cap for a single simulation run, to avoid a runaway subprocess
// hanging an HTTP request forever on pathological inputs.
const RUN_TIMEOUT_MS = 120_000;

async function spawnStage1(args: string[], runDir: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(PYTHON_BIN, [path.join(ENGINE_DIR, "run_stage1.py"), ...args], {
      cwd: ENGINE_DIR,
    });

    let stderr = "";
    let stdout = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Simulation timed out"));
    }, RUN_TIMEOUT_MS);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) {
        logger.info({ stdout, runDir }, "Stage 1 engine completed successfully");
        resolve();
        return;
      }
      logger.error({ code, stderr, stdout, runDir }, "Stage 1 engine subprocess failed");

      // Attempt to extract a structured error from the last JSON line the
      // Python script writes to stderr.  If that fails (e.g. it's a raw
      // Python traceback from an unhandled import error), surface the FULL
      // stderr so the caller — and the HTTP response — contain the real cause
      // rather than a generic placeholder.
      let message: string;
      try {
        const lastLine = stderr.trim().split("\n").pop() ?? "";
        const parsed = JSON.parse(lastLine);
        message = parsed.error ? String(parsed.error) : lastLine;
      } catch {
        // stderr is a plain Python traceback — expose it verbatim
        message = stderr.trim() || stdout.trim() || "Simulation failed (no output)";
      }
      reject(new Error(message));
    });
  });
}

/**
 * Stage 0 mode: consumes a prior Stage 0 run's canonical mask + processed
 * map directly (never re-reads the original upload). The scientific
 * computation (sparse FDFD solve) has no faithful JS equivalent, so the
 * original Python algorithm is preserved and invoked directly rather than
 * reimplemented in TypeScript.
 */
export async function runStage1EngineFromStage0(
  maskPath: string,
  processedMapPath: string,
  fields: Stage1FormFields,
  runDir: string,
): Promise<Stage1EngineResult> {
  const paramsPath = path.join(runDir, "params.json");
  await fs.writeFile(paramsPath, JSON.stringify(fields));

  await spawnStage1(["stage0", maskPath, processedMapPath, paramsPath, runDir], runDir);

  const resultRaw = await fs.readFile(path.join(runDir, "result.json"), "utf-8");
  return JSON.parse(resultRaw) as Stage1EngineResult;
}

/**
 * Raw mode (Workflow A — "Simulation Ready Map"): the user has explicitly
 * chosen to upload a map that is already in the simulator's native format.
 * No automatic format detection or rejection happens here.
 */
export async function runStage1EngineFromRawImage(
  imagePath: string,
  fields: Stage1FormFields,
  runDir: string,
): Promise<Stage1EngineResult> {
  const paramsPath = path.join(runDir, "params.json");
  await fs.writeFile(paramsPath, JSON.stringify(fields));

  await spawnStage1(["raw", imagePath, paramsPath, runDir], runDir);

  const resultRaw = await fs.readFile(path.join(runDir, "result.json"), "utf-8");
  return JSON.parse(resultRaw) as Stage1EngineResult;
}
