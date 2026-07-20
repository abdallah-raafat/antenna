const HTML_CACHE_CONTROL = "no-store, max-age=0, must-revalidate";

export default {
  async fetch(request, env): Promise<Response> {
    const upstream = await env.ORIGIN.fetch(request);
    const headers = new Headers(upstream.headers);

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
