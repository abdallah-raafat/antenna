import application from "vinext/server/fetch-handler";

type FetchArguments = Parameters<typeof application.fetch>;

export default {
  async fetch(
    request: FetchArguments[0],
    env: FetchArguments[1],
    ctx: FetchArguments[2],
  ): Promise<Response> {
    const response = await application.fetch(request, env, ctx);
    const contentType = response.headers.get("content-type") ?? "";
    const isApi = new URL(request.url).pathname.startsWith("/api/");
    if (!isApi && !contentType.includes("text/html")) return response;

    const uncached = new Response(response.body, response);
    uncached.headers.set(
      "Cache-Control",
      "no-store, max-age=0, must-revalidate",
    );
    uncached.headers.set("Pragma", "no-cache");
    uncached.headers.set("Expires", "0");
    return uncached;
  },
};
