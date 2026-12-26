import { scrypt, timingSafeEqual } from "node:crypto";
import { Env, storeMode } from "./env";
import { easypost, parcelsReady } from "./easypost";
import { HttpError, adminCookie, cookieValue, json } from "./http";
import { letterPdf } from "./labels";

type OrderRow = {
  id: number;
  created: number;
  name: string;
  email: string;
  address: string;
  books: number;
  paid: number;
  contribution: number;
  note: string;
  status: string;
  shipment: string | null;
  rate: string | null;
  service: string | null;
  postage: number | null;
  expires: number | null;
  tracking: string | null;
  label_key: string | null;
};

function scryptHash(password: string, salt: Uint8Array): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(new Uint8Array(key));
    });
  });
}

function fromHex(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function clientIp(request: Request): string {
  return request.headers.get("CF-Connecting-IP") || "local";
}

async function login(request: Request, env: Env, data: Record<string, unknown>): Promise<Response> {
  const ip = clientIp(request);
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("DELETE FROM login_attempts WHERE at < ?").bind(now - 300).run();
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND at >= ?")
    .bind(ip, now - 300)
    .first<{ n: number }>();
  if ((recent?.n || 0) >= 8) return json(429, { error: "Too many attempts. Try again in five minutes." });
  await env.DB.prepare("INSERT INTO login_attempts (ip, at) VALUES (?, ?)").bind(ip, now).run();

  const stored = env.ADMIN_HASH || "";
  const [saltHex, digestHex] = stored.split(":");
  if (!saltHex || !digestHex || !env.ADMIN_EMAIL) return json(401, { error: "Check your email and password." });
  const actual = await scryptHash(String(data.password || ""), fromHex(saltHex));
  const expected = fromHex(digestHex);
  const emailOk = String(data.email || "").toLowerCase().trim() === env.ADMIN_EMAIL.toLowerCase().trim();
  const passwordOk = actual.length === expected.length && timingSafeEqual(actual, expected);
  if (!emailOk || !passwordOk) return json(401, { error: "Check your email and password." });

  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM login_attempts WHERE ip = ?").bind(ip),
    env.DB.prepare("DELETE FROM admin_sessions WHERE expires < ?").bind(now),
    env.DB.prepare("INSERT INTO admin_sessions (token_hash, expires) VALUES (?, ?)").bind(await sha256(token), now + 28800),
  ]);
  return json(200, {}, adminCookie(token, request, 28800));
}

async function sessionOk(request: Request, env: Env): Promise<boolean> {
  const token = cookieValue(request, "arbor_admin");
  if (!token) return false;
  const row = await env.DB.prepare("SELECT expires FROM admin_sessions WHERE token_hash = ?")
    .bind(await sha256(token))
    .first<{ expires: number }>();
  return !!row && row.expires >= Math.floor(Date.now() / 1000);
}

function missingSettings(env: Env): string[] {
  const mode = storeMode(env);
  const keys = mode === "live"
    ? ["EASYPOST_PROD_KEY", "SHIP_FROM_JSON", "PARCELS_JSON", "STRIPE_PROD_WEBHOOK_SECRET", "STRIPE_PROD_SK", "STRIPE_PROD_PK"]
    : ["EASYPOST_TEST_KEY", "SHIP_FROM_JSON", "PARCELS_JSON", "STRIPE_WEBHOOK_SECRET", "STRIPE_SK", "STRIPE_PK"];
  return keys.filter((key) => !env[key as keyof Env]);
}

async function dashboard(env: Env) {
  const orders = await env.DB.prepare(`SELECT id, created, name, email, address, books, paid, contribution, note, status, service, postage, tracking
    FROM orders ORDER BY created DESC, id DESC`).all<OrderRow>();
  const stock = await env.DB.prepare("SELECT supply, sold, reserved FROM inventory WHERE id = 1").first<{
    supply: number | null;
    sold: number;
    reserved: number;
  }>();
  const supply = stock?.supply ?? null;
  const available = supply === null ? null : supply - (stock?.sold || 0) - (stock?.reserved || 0);
  return {
    orders: orders.results.map((order) => ({ ...order, address: JSON.parse(order.address || "{}") })),
    missing: missingSettings(env),
    supply,
    available,
    mode: storeMode(env),
  };
}

function selectedIds(data: Record<string, unknown>): number[] {
  const ids = data.ids;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 50 || ids.some((id) => typeof id !== "number" || !Number.isInteger(id)) || new Set(ids).size !== ids.length) {
    throw new HttpError(400, "Select between 1 and 50 orders.");
  }
  return ids as number[];
}

async function loadRows(env: Env, ids: number[]): Promise<OrderRow[]> {
  const rows: OrderRow[] = [];
  for (const id of ids) {
    const row = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first<OrderRow>();
    if (!row) throw new HttpError(400, "Refresh the order list.");
    rows.push(row);
  }
  return rows;
}

function parcelFor(env: Env, books: number) {
  const sender = JSON.parse(env.SHIP_FROM_JSON || "{}") as Record<string, unknown>;
  const parcels = JSON.parse(env.PARCELS_JSON || "{}") as Record<string, Record<string, number>>;
  const parcel = parcels[String(books)];
  if (!Object.keys(sender).length || !parcel || !parcel.weight || !parcel.length || !parcel.width || !parcel.height) {
    throw new HttpError(400, `Configure the return address and package for ${books} book(s) in the Worker settings.`);
  }
  return { sender, parcel };
}

async function quoteOrder(env: Env, row: OrderRow) {
  if (storeMode(env) === "live" && !parcelsReady(env)) {
    throw new HttpError(400, "Live labels stay blocked until every quantity from 1 through 20 has a measured parcel.");
  }
  const { sender, parcel } = parcelFor(env, row.books);
  const address = JSON.parse(row.address || "{}") as Record<string, string>;
  if (address.country !== "US" || !address.line1 || !address.postal_code) throw new HttpError(400, "Incomplete US shipping address.");
  const options: Record<string, string> = { label_format: "PNG", label_size: "4x6" };
  const services = new Set(["GroundAdvantage"]);
  if (env.MEDIA_MAIL_ELIGIBLE === "true") {
    options.special_rates_eligibility = "USPS.MEDIAMAIL";
    services.add("MediaMail");
  }
  const job = await easypost(env, "", {
    shipment: {
      to_address: {
        name: row.name,
        street1: address.line1,
        street2: address.line2 || "",
        city: address.city,
        state: address.state,
        zip: address.postal_code,
        country: "US",
      },
      from_address: sender,
      parcel,
      options,
      reference: `arbor-${row.id}`,
    },
  });
  const rates = ((job.rates as Array<Record<string, string>>) || []).filter((rate) =>
    rate.carrier === "USPS" && rate.currency === "USD" && services.has(rate.service));
  if (!rates.length) throw new HttpError(400, "No eligible USPS rate returned. Check package and address.");
  rates.sort((a, b) => Number(a.rate) - Number(b.rate));
  const chosen = rates[0];
  await env.DB.prepare("UPDATE orders SET shipment = ?, rate = ?, service = ?, postage = ?, expires = ? WHERE id = ?")
    .bind(job.id, chosen.id, chosen.service, Math.round(Number(chosen.rate) * 100), Math.floor(Date.now() / 1000) + 600, row.id)
    .run();
}

async function buyLabel(env: Env, row: OrderRow) {
  if (storeMode(env) === "live" && !parcelsReady(env)) {
    throw new HttpError(400, "Live labels stay blocked until every quantity from 1 through 20 has a measured parcel.");
  }
  const path = `/${row.shipment}`;
  let job: Record<string, unknown>;
  if (row.status === "Ready") {
    await env.DB.prepare("UPDATE orders SET status = 'Checking' WHERE id = ?").bind(row.id).run();
    job = await easypost(env, `${path}/buy`, { rate: { id: row.rate } });
  } else {
    job = await easypost(env, path);
  }
  const label = job.postage_label as { label_url?: string } | undefined;
  if (!label?.label_url) throw new HttpError(400, "Purchase unconfirmed. Check EasyPost before retrying.");
  if (!label.label_url.startsWith("https://")) throw new HttpError(400, "Unexpected label URL.");
  const imageResponse = await fetch(label.label_url);
  if (!imageResponse.ok) throw new HttpError(502, "Carrier connection failed. Refresh and check pending purchases.");
  const image = new Uint8Array(await imageResponse.arrayBuffer());
  if (image[0] !== 0x89 || image[1] !== 0x50 || image[2] !== 0x4e || image[3] !== 0x47) {
    throw new HttpError(400, "Expected a PNG shipping label.");
  }
  const key = `labels/${row.id}.png`;
  await env.LABELS.put(key, image, { httpMetadata: { contentType: "image/png" } });
  await env.DB.prepare("UPDATE orders SET status = 'Label ready', tracking = ?, label_key = ? WHERE id = ?")
    .bind(String(job.tracking_code || ""), key, row.id)
    .run();
}

async function act(env: Env, op: string, data: Record<string, unknown>): Promise<Response> {
  if (op === "stock") {
    const count = data.supply;
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0 || count > 1_000_000) {
      throw new HttpError(400, "Enter the total number of sellable copies.");
    }
    const stock = await env.DB.prepare("SELECT sold, reserved FROM inventory WHERE id = 1").first<{ sold: number; reserved: number }>();
    if (stock && count < stock.sold + stock.reserved) throw new HttpError(400, "Supply cannot be lower than books already sold or reserved.");
    await env.DB.prepare(`INSERT INTO inventory (id, supply, sold, reserved) VALUES (1, ?, 0, 0)
      ON CONFLICT(id) DO UPDATE SET supply = excluded.supply`).bind(count).run();
    return json(200, {});
  }

  const ids = selectedIds(data);
  const rows = await loadRows(env, ids);
  if (op === "pdf") {
    const pdf = await letterPdf(env, rows);
    return new Response(pdf, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="shipping-labels.pdf"',
        "Cache-Control": "private, no-store",
      },
    });
  }

  const expected: Record<string, string> = { quote: "Ready", buy: "Ready", hand: "Ready", check: "Checking", sent: "Label ready" };
  if (!expected[op] || rows.some((row) => row.status !== expected[op])) {
    throw new HttpError(400, "Selection has changed. Refresh and try again.");
  }
  if (op === "buy") {
    const rates = (data.rates || {}) as Record<string, string>;
    const now = Math.floor(Date.now() / 1000);
    if (rows.some((row) => !row.expires || row.expires < now || rates[String(row.id)] !== row.rate)) {
      throw new HttpError(400, "Rates changed or expired. Review postage again.");
    }
  }
  if (op === "hand" || op === "sent") {
    const status = op === "hand" ? "Hand-delivered" : "Mailed";
    await env.DB.prepare(`UPDATE orders SET status = ? WHERE id IN (${ids.map(() => "?").join(",")})`).bind(status, ...ids).run();
    return json(200, {});
  }
  for (const row of rows) {
    if (op === "quote") await quoteOrder(env, row);
    else await buyLabel(env, row);
  }
  if (op === "quote") {
    const quotes = [];
    for (const id of ids) {
      quotes.push(await env.DB.prepare("SELECT id, rate, service, postage FROM orders WHERE id = ?").bind(id).first());
    }
    return json(200, { quotes });
  }
  return json(200, {});
}

export async function handleAdmin(request: Request, env: Env, op: string): Promise<Response> {
  if (request.method !== "POST") return json(405, {});
  try {
    if (request.headers.get("X-Arbor-Admin") !== "1") return json(403, {});
    const length = Number(request.headers.get("Content-Length") || "0");
    if (!Number.isFinite(length) || length <= 0 || length > 16384) return json(403, {});
    const data = await request.json() as Record<string, unknown>;
    if (op === "login") return await login(request, env, data);
    if (!(await sessionOk(request, env))) return json(401, { error: "Please sign in." });
    if (op === "logout") {
      const token = cookieValue(request, "arbor_admin");
      if (token) await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash = ?").bind(await sha256(token)).run();
      return json(200, {}, adminCookie("", request, 0));
    }
    if (op === "orders") return json(200, await dashboard(env));
    return await act(env, op, data);
  } catch (error) {
    if (error instanceof HttpError) return json(error.status, { error: error.message });
    return json(500, { error: "Could not complete the request. Check settings and refresh orders." });
  }
}
