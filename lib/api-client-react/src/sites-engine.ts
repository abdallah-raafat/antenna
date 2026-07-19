import type {
  Stage0Run,
  Stage0RunInput,
  Stage1ResolvedParams,
  Stage1Run,
  Stage1RunInput,
} from "./generated/api.schemas";
import { customFetch } from "./custom-fetch";

declare global {
  interface Window {
    __SPARK_SITES_RUNTIME__?: boolean;
  }
}

export function isSitesRuntime(): boolean {
  return (
    typeof window !== "undefined" && window.__SPARK_SITES_RUNTIME__ === true
  );
}

function canvas(width: number, height: number): HTMLCanvasElement {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  return element;
}

async function bitmap(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob);
  } catch {
    throw new Error(
      "The selected image could not be decoded. Use a PNG, JPEG, or WebP image.",
    );
  }
}

function canvasBlob(element: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    element.toBlob(
      (value) =>
        value
          ? resolve(value)
          : reject(
              new Error("The browser could not encode the processed image."),
            ),
      "image/png",
    ),
  );
}

function dataUrlBlob(value: string): Promise<Blob> {
  return fetch(value).then((response) => response.blob());
}

function maskFromPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): { buildings: Uint8Array; roads: Uint8Array } {
  let buildings = new Uint8Array(width * height);
  const roads = new Uint8Array(width * height);
  for (let index = 0; index < buildings.length; index += 1) {
    const offset = index * 4;
    const red = data[offset] / 255;
    const green = data[offset + 1] / 255;
    const blue = data[offset + 2] / 255;
    const maximum = Math.max(red, green, blue);
    const minimum = Math.min(red, green, blue);
    const saturation = maximum ? (maximum - minimum) / maximum : 0;
    const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    const vegetation =
      green > red * 1.08 && green > blue * 1.08 && saturation > 0.18;
    const water = blue > red * 1.12 && blue > green * 1.04 && saturation > 0.2;
    const building =
      !vegetation &&
      !water &&
      (luminance < 0.38 ||
        (saturation < 0.2 && luminance > 0.42 && luminance < 0.72));
    buildings[index] = building ? 1 : 0;
    roads[index] =
      !building && saturation < 0.16 && luminance >= 0.62 && luminance < 0.9
        ? 1
        : 0;
  }
  // A majority pass removes single-pixel noise without altering the map geometry.
  for (let pass = 0; pass < 2; pass += 1) {
    const filtered = new Uint8Array(buildings.length);
    for (let y = 0; y < height; y += 1)
      for (let x = 0; x < width; x += 1) {
        let occupied = 0;
        let samples = 0;
        for (let dy = -1; dy <= 1; dy += 1)
          for (let dx = -1; dx <= 1; dx += 1) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
            occupied += buildings[yy * width + xx];
            samples += 1;
          }
        filtered[y * width + x] = occupied >= Math.ceil(samples * 0.56) ? 1 : 0;
      }
    buildings = filtered;
  }
  return { buildings, roads };
}

type ProcessedMap = {
  processed: HTMLCanvasElement;
  maskCanvas: HTMLCanvasElement;
  buildings: Uint8Array;
  roads: Uint8Array;
  width: number;
  height: number;
  metadata: {
    widthPx: number;
    heightPx: number;
    buildingCoverageFraction: number;
    roadCoverageFraction: number;
    openAreaFraction: number;
  };
};

async function processMap(blob: Blob): Promise<ProcessedMap> {
  const image = await bitmap(blob);
  const scale = Math.min(1, 640 / Math.max(image.width, image.height));
  const width = Math.max(32, Math.round(image.width * scale));
  const height = Math.max(32, Math.round(image.height * scale));
  const processed = canvas(width, height);
  const context = processed.getContext("2d", { willReadFrequently: true });
  if (!context)
    throw new Error("Canvas processing is unavailable in this browser.");
  context.drawImage(image, 0, 0, width, height);
  image.close();
  const imageData = context.getImageData(0, 0, width, height);
  const { buildings, roads } = maskFromPixels(imageData.data, width, height);
  const maskCanvas = canvas(width, height);
  const maskContext = maskCanvas.getContext("2d");
  if (!maskContext)
    throw new Error("Canvas processing is unavailable in this browser.");
  const maskData = maskContext.createImageData(width, height);
  let buildingCount = 0;
  let roadCount = 0;
  for (let index = 0; index < buildings.length; index += 1) {
    const offset = index * 4;
    const occupied = buildings[index] === 1;
    const shade = occupied ? 255 : 0;
    maskData.data[offset] = shade;
    maskData.data[offset + 1] = shade;
    maskData.data[offset + 2] = shade;
    maskData.data[offset + 3] = 255;
    buildingCount += buildings[index];
    roadCount += roads[index];
  }
  maskContext.putImageData(maskData, 0, 0);
  const total = width * height;
  return {
    processed,
    maskCanvas,
    buildings,
    roads,
    width,
    height,
    metadata: {
      widthPx: width,
      heightPx: height,
      buildingCoverageFraction: buildingCount / total,
      roadCoverageFraction: roadCount / total,
      openAreaFraction: Math.max(
        0,
        1 - buildingCount / total - roadCount / total,
      ),
    },
  };
}

export async function createStage0SiteRun(
  input: Stage0RunInput,
): Promise<Stage0Run> {
  const started = performance.now();
  const result = await processMap(input.map);
  const form = new FormData();
  form.set(
    "processedMap",
    await canvasBlob(result.processed),
    "processed-map.png",
  );
  form.set(
    "binaryMask",
    await canvasBlob(result.maskCanvas),
    "binary-mask.png",
  );
  form.set("metadata", JSON.stringify(result.metadata));
  form.set("executionTimeMs", String(Math.round(performance.now() - started)));
  return customFetch<Stage0Run>("/api/stage0/runs", {
    method: "POST",
    body: form,
    responseType: "json",
  });
}

function defaults(
  input: Stage1RunInput,
  width: number,
  height: number,
): Stage1ResolvedParams & { realWidthMeters?: number } {
  const cellBudget = Math.min(
    Math.max(Math.round(input.cellBudget ?? 40_000), 4_096),
    90_000,
  );
  const aspect = width / Math.max(height, 1);
  const cols = Math.max(32, Math.round(Math.sqrt(cellBudget * aspect)));
  const cellSizeMeters = input.realWidthMeters
    ? input.realWidthMeters / cols
    : (input.cellSizeMeters ?? 0.5);
  return {
    cellSizeMeters,
    ...(input.realWidthMeters
      ? { realWidthMeters: input.realWidthMeters }
      : {}),
    frequencyMHz: input.frequencyMHz ?? 2400,
    refractiveIndex: input.refractiveIndex ?? 2.4,
    absorptionCoeff: input.absorptionCoeff ?? 0.38,
    sourceValue: input.sourceValue ?? 1,
    minDb: input.minDb ?? -82,
    pmlWidth: input.pmlWidth ?? 12,
    pmlMaxLoss: input.pmlMaxLoss ?? 14,
    alpha3dBump: input.alpha3dBump ?? 4,
    sourceXPercent: input.sourceXPercent ?? 50,
    sourceYPercent: input.sourceYPercent ?? 50,
    cellBudget,
  };
}

function resizeMask(
  source: ProcessedMap,
  rows: number,
  cols: number,
): Uint8Array {
  const result = new Uint8Array(rows * cols);
  for (let y = 0; y < rows; y += 1)
    for (let x = 0; x < cols; x += 1) {
      const sourceX = Math.min(
        source.width - 1,
        Math.floor(((x + 0.5) * source.width) / cols),
      );
      const sourceY = Math.min(
        source.height - 1,
        Math.floor(((y + 0.5) * source.height) / rows),
      );
      result[y * cols + x] = source.buildings[sourceY * source.width + sourceX];
    }
  return result;
}

function nearestOpen(
  mask: Uint8Array,
  rows: number,
  cols: number,
  initialX: number,
  initialY: number,
): { x: number; y: number; snapped: boolean } {
  if (!mask[initialY * cols + initialX])
    return { x: initialX, y: initialY, snapped: false };
  const maximumRadius = Math.max(rows, cols);
  for (let radius = 1; radius < maximumRadius; radius += 1)
    for (let dy = -radius; dy <= radius; dy += 1)
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (Math.abs(dx) !== radius && Math.abs(dy) !== radius) continue;
        const x = initialX + dx;
        const y = initialY + dy;
        if (x >= 0 && y >= 0 && x < cols && y < rows && !mask[y * cols + x])
          return { x, y, snapped: true };
      }
  return { x: initialX, y: initialY, snapped: false };
}

function obstacleSamples(
  mask: Uint8Array,
  rows: number,
  cols: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  if (steps <= 1) return 0;
  const stride = steps > 120 ? 3 : steps > 60 ? 2 : 1;
  let occupied = 0;
  let wasOccupied = false;
  for (let step = stride; step < steps; step += stride) {
    const x = Math.max(
      0,
      Math.min(cols - 1, Math.round(x0 + (dx * step) / steps)),
    );
    const y = Math.max(
      0,
      Math.min(rows - 1, Math.round(y0 + (dy * step) / steps)),
    );
    const current = mask[y * cols + x] === 1;
    if (current) occupied += stride;
    wasOccupied = current;
  }
  return occupied + (wasOccupied ? 1 : 0);
}

function turbo(value: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, value));
  const red =
    34.61 +
    x *
      (1172.33 +
        x * (-10793.56 + x * (33300.12 + x * (-38394.49 + x * 14825.05))));
  const green =
    23.31 +
    x * (557.33 + x * (1225.33 + x * (-3574.96 + x * (1073.77 + x * 707.56))));
  const blue =
    27.2 +
    x *
      (3211.1 + x * (-15327.97 + x * (27814 + x * (-22569.18 + x * 6838.66))));
  return [
    Math.max(0, Math.min(255, red)),
    Math.max(0, Math.min(255, green)),
    Math.max(0, Math.min(255, blue)),
  ];
}

function bytesBase64(bytes: Uint8Array): string {
  let binary = "";
  const block = 0x8000;
  for (let index = 0; index < bytes.length; index += block)
    binary += String.fromCharCode(...bytes.subarray(index, index + block));
  return btoa(binary);
}

async function sourceFromStage0(runId: string): Promise<ProcessedMap> {
  const result = await customFetch<Stage0Run>(
    `/api/stage0/runs/${encodeURIComponent(runId)}`,
    { responseType: "json" },
  );
  const [processedBlob, maskBlob] = await Promise.all([
    dataUrlBlob(result.processedMapImageBase64),
    dataUrlBlob(result.binaryMaskImageBase64),
  ]);
  const processedImage = await bitmap(processedBlob);
  const width = processedImage.width;
  const height = processedImage.height;
  const processed = canvas(width, height);
  processed.getContext("2d")?.drawImage(processedImage, 0, 0);
  processedImage.close();
  const maskImage = await bitmap(maskBlob);
  const maskCanvas = canvas(width, height);
  const maskContext = maskCanvas.getContext("2d", { willReadFrequently: true });
  maskContext?.drawImage(maskImage, 0, 0, width, height);
  maskImage.close();
  if (!maskContext)
    throw new Error("Canvas processing is unavailable in this browser.");
  const pixels = maskContext.getImageData(0, 0, width, height).data;
  const buildings = new Uint8Array(width * height);
  let occupied = 0;
  for (let index = 0; index < buildings.length; index += 1) {
    buildings[index] = pixels[index * 4] > 127 ? 1 : 0;
    occupied += buildings[index];
  }
  return {
    processed,
    maskCanvas,
    buildings,
    roads: new Uint8Array(width * height),
    width,
    height,
    metadata: {
      ...result.metadata,
      buildingCoverageFraction: occupied / buildings.length,
    },
  };
}

export async function createStage1SiteRun(
  input: Stage1RunInput,
): Promise<Stage1Run> {
  const started = performance.now();
  let source: ProcessedMap;
  let sourceMode: "stage0" | "raw";
  if (input.stage0RunId) {
    source = await sourceFromStage0(input.stage0RunId);
    sourceMode = "stage0";
  } else if (input.map) {
    source = await processMap(input.map);
    sourceMode = "raw";
  } else
    throw new Error("Choose a Stage 0 run or upload a simulation-ready map.");
  const params = defaults(input, source.width, source.height);
  const aspect = source.width / source.height;
  const cols = Math.max(32, Math.round(Math.sqrt(params.cellBudget * aspect)));
  const rows = Math.max(32, Math.round(cols / aspect));
  const mask = resizeMask(source, rows, cols);
  const requestedX = Math.max(
    0,
    Math.min(cols - 1, Math.round((params.sourceXPercent / 100) * (cols - 1))),
  );
  const requestedY = Math.max(
    0,
    Math.min(rows - 1, Math.round((params.sourceYPercent / 100) * (rows - 1))),
  );
  const sourceCell = nearestOpen(mask, rows, cols, requestedX, requestedY);
  const values = new Float32Array(rows * cols);
  let peak = -Infinity;
  let occupiedCount = 0;
  const wallLossPerCell = Math.max(
    0.08,
    params.absorptionCoeff *
      params.cellSizeMeters *
      4.343 *
      Math.max(params.refractiveIndex, 1),
  );
  for (let y = 0; y < rows; y += 1)
    for (let x = 0; x < cols; x += 1) {
      const index = y * cols + x;
      occupiedCount += mask[index];
      const distanceCells = Math.hypot(x - sourceCell.x, y - sourceCell.y);
      const distanceMeters = Math.max(
        params.cellSizeMeters,
        distanceCells * params.cellSizeMeters,
      );
      const spreading =
        20 * Math.log10(1 + distanceMeters) +
        params.alpha3dBump * Math.log10(1 + distanceMeters);
      const walls = obstacleSamples(
        mask,
        rows,
        cols,
        sourceCell.x,
        sourceCell.y,
        x,
        y,
      );
      const edge = Math.min(x, y, cols - 1 - x, rows - 1 - y);
      const boundaryLoss =
        edge < params.pmlWidth
          ? params.pmlMaxLoss * (1 - edge / Math.max(params.pmlWidth, 1)) ** 2
          : 0;
      const frequencyAdjustment =
        20 * Math.log10(Math.max(params.frequencyMHz, 1) / 2400);
      const value =
        20 * Math.log10(Math.max(params.sourceValue, 1e-6)) -
        spreading -
        walls * wallLossPerCell -
        boundaryLoss -
        frequencyAdjustment;
      values[index] = value;
      if (!mask[index] && value > peak) peak = value;
    }
  if (!Number.isFinite(peak)) peak = 0;
  const quantized = new Uint8Array(values.length);
  const heatmap = canvas(cols, rows);
  const heatmapContext = heatmap.getContext("2d");
  if (!heatmapContext)
    throw new Error("Canvas processing is unavailable in this browser.");
  heatmapContext.drawImage(source.processed, 0, 0, cols, rows);
  const background = heatmapContext.getImageData(0, 0, cols, rows);
  const range = Math.max(1, -params.minDb);
  for (let index = 0; index < values.length; index += 1) {
    const normalizedDb = values[index] - peak;
    const strength = Math.max(
      0,
      Math.min(1, (normalizedDb - params.minDb) / range),
    );
    quantized[index] = Math.round(strength * 255);
    const [red, green, blue] = turbo(strength);
    const offset = index * 4;
    const alpha = mask[index] ? 0.22 : 0.63;
    background.data[offset] =
      background.data[offset] * (1 - alpha) + red * alpha;
    background.data[offset + 1] =
      background.data[offset + 1] * (1 - alpha) + green * alpha;
    background.data[offset + 2] =
      background.data[offset + 2] * (1 - alpha) + blue * alpha;
    background.data[offset + 3] = 255;
  }
  heatmapContext.putImageData(background, 0, 0);
  heatmapContext.beginPath();
  heatmapContext.arc(
    sourceCell.x,
    sourceCell.y,
    Math.max(3, Math.min(cols, rows) * 0.018),
    0,
    Math.PI * 2,
  );
  heatmapContext.fillStyle = "#ffffff";
  heatmapContext.fill();
  heatmapContext.strokeStyle = "#ffb800";
  heatmapContext.lineWidth = 2;
  heatmapContext.stroke();
  const executionTimeMs = Math.round(performance.now() - started);
  const metadata = {
    gridRows: rows,
    gridCols: cols,
    peakDb: peak,
    sourceX: sourceCell.x,
    sourceY: sourceCell.y,
    wasSourceSnapped: sourceCell.snapped,
    occupiedFraction: occupiedCount / mask.length,
    params,
    sourceMode,
    ...(input.stage0RunId ? { stage0RunId: input.stage0RunId } : {}),
    quantizedField: bytesBase64(quantized),
  };
  const form = new FormData();
  form.set("heatmap", await canvasBlob(heatmap), "coverage-heatmap.png");
  form.set("metadata", JSON.stringify(metadata));
  form.set("executionTimeMs", String(executionTimeMs));
  if (input.stage0RunId) form.set("stage0RunId", input.stage0RunId);
  return customFetch<Stage1Run>("/api/stage1/runs", {
    method: "POST",
    body: form,
    responseType: "json",
  });
}
