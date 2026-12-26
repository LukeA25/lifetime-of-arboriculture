import { handleAdmin } from "./admin";
import { Env } from "./env";
import { json } from "./http";
import { configResponse, createCheckout, handleWebhook, sessionStatus } from "./orders";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/api/config" && request.method === "GET") return await configResponse(env);
      if (url.pathname === "/api/checkout" && request.method === "POST") return await createCheckout(request, env);
      if (url.pathname === "/api/session" && request.method === "GET") return await sessionStatus(request, env);
      if (url.pathname === "/api/stripe/webhook") return await handleWebhook(request, env);
      if (url.pathname.startsWith("/api/admin/")) {
        return await handleAdmin(request, env, url.pathname.slice("/api/admin/".length));
      }
      if (url.pathname === "/admin" || url.pathname === "/admin/") {
        if (!env.ASSETS) return new Response("Admin page unavailable.", { status: 404 });
        return env.ASSETS.fetch(new URL("/admin.html", url));
      }
      if (url.pathname.startsWith("/api/")) return json(404, { error: "Not found." });
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response("Not found", { status: 404 });
    } catch {
      return json(500, { error: "Could not complete the request." });
    }
  },
};
