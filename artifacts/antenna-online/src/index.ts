const HTML_CACHE_CONTROL = "no-store, max-age=0, must-revalidate";
const ORIGIN_URL = "https://antenna.abdallahrafat73.workers.dev";

export default {
  async fetch(request, env): Promise<Response> {
    const incomingUrl = new URL(request.url);
    const originUrl = new URL(
      incomingUrl.pathname + incomingUrl.search,
      ORIGIN_URL,
    );
    const requestHeaders = new Headers(request.headers);
    const browserOrigin = requestHeaders.get("origin");

    if (browserOrigin) requestHeaders.set("origin", ORIGIN_URL);
    const referer = requestHeaders.get("referer");
    if (referer)
      requestHeaders.set(
        "referer",
        referer.replace(incomingUrl.origin, ORIGIN_URL),
      );

    const upstreamRequest = new Request(originUrl, {
      method: request.method,
      headers: requestHeaders,
      body:
        request.method === "GET" || request.method === "HEAD"
          ? undefined
          : request.body,
      redirect: "manual",
    });
    const upstream = await env.ORIGIN.fetch(upstreamRequest);
    const headers = new Headers(upstream.headers);

    const location = headers.get("location");
    if (location)
      headers.set("location", location.replace(ORIGIN_URL, incomingUrl.origin));

    if (headers.get("content-type")?.includes("text/html")) {
      headers.set("cache-control", HTML_CACHE_CONTROL);
      headers.set("expires", "0");
      headers.set("pragma", "no-cache");
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers,
    });
  },
} satisfies ExportedHandler<Env>;
