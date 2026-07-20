import { ApiError } from "./core";

const MODEL_OWNER = "Xenova";
const MODEL_NAME = "segformer-b0-finetuned-ade-512-512";
const MODEL_REVISION = "main";
const SAFE_SEGMENT = /^[A-Za-z0-9._~-]+$/;

function copyHeader(source: Headers, target: Headers, name: string): void {
  const value = source.get(name);
  if (value) target.set(name, value);
}

export async function handleModelFile(
  request: Request,
  path: string[],
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    throw new ApiError(405, "METHOD_NOT_ALLOWED", "Use GET or HEAD.");
  }

  const [owner, model, resolve, revision, ...fileParts] = path;
  if (
    owner !== MODEL_OWNER ||
    model !== MODEL_NAME ||
    resolve !== "resolve" ||
    revision !== MODEL_REVISION ||
    fileParts.length === 0 ||
    !fileParts.every((part) => SAFE_SEGMENT.test(part))
  ) {
    throw new ApiError(404, "MODEL_FILE_NOT_FOUND", "Model file not found.");
  }

  const upstreamUrl = new URL(
    `https://huggingface.co/${MODEL_OWNER}/${MODEL_NAME}/resolve/${MODEL_REVISION}/${fileParts.join("/")}`,
  );
  const upstreamHeaders = new Headers();
  for (const name of ["range", "if-none-match", "if-modified-since"]) {
    copyHeader(request.headers, upstreamHeaders, name);
  }

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, {
      method: request.method,
      headers: upstreamHeaders,
      redirect: "follow",
    });
  } catch {
    throw new ApiError(
      502,
      "MODEL_UPSTREAM_UNAVAILABLE",
      "The heatmap AI model is temporarily unavailable.",
    );
  }

  const responseHeaders = new Headers();
  for (const name of [
    "accept-ranges",
    "content-length",
    "content-range",
    "content-type",
    "etag",
    "last-modified",
  ]) {
    copyHeader(upstream.headers, responseHeaders, name);
  }
  responseHeaders.set(
    "cache-control",
    upstream.ok
      ? "public, max-age=86400, stale-while-revalidate=604800"
      : "no-store",
  );
  responseHeaders.set("x-content-type-options", "nosniff");

  return new Response(request.method === "HEAD" ? null : upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}
