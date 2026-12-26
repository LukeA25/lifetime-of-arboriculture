export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function json(status: number, payload: unknown, cookie?: string): Response {
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  if (cookie) headers.set("Set-Cookie", cookie);
  return new Response(JSON.stringify(payload), { status, headers });
}

export async function readJson(request: Request, limit: number): Promise<unknown> {
  const length = Number(request.headers.get("Content-Length") || "0");
  if (!Number.isFinite(length) || length <= 0 || length > limit) {
    throw new HttpError(400, "The order could not be read.");
  }
  const raw = await request.text();
  if (raw.length > limit) throw new HttpError(400, "The order could not be read.");
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, "The order could not be read.");
  }
}

export function hostName(request: Request): string {
  return (request.headers.get("Host") || new URL(request.url).host).toLowerCase();
}

export function publicOrigin(request: Request): string {
  const host = hostName(request);
  const bare = host.split(":")[0];
  if (bare === "lifetimeofarboriculture.com" || bare === "www.lifetimeofarboriculture.com") {
    return `https://${bare}`;
  }
  if (bare === "localhost" || bare === "127.0.0.1") return `http://${host}`;
  if (bare.endsWith(".workers.dev")) return `https://${host}`;
  throw new HttpError(400, "Checkout is not available on this host.");
}

export function cookieValue(request: Request, name: string): string {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return "";
}

export function adminCookie(token: string, request: Request, maxAge: number): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `arbor_admin=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}
