import { env, exports } from "cloudflare:workers";
import { PDFDocument } from "pdf-lib";
import Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { Env as WorkerEnv } from "../src/env";
import { parseOrder, lineItems } from "../src/orders";

const ORIGIN = "https://lifetimeofarboriculture.com";
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAIAAAAECAIAAAArjXluAAAAC0lEQVR4nGNgwA0AABwAAVTiHp4AAAAASUVORK5CYII="), (c) => c.charCodeAt(0));

type Call = { url: string; body: string };

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

let calls: Call[] = [];
let sessionSeq = 0;
let buyCount = 0;
let buyMode: "ok" | "uncertain" = "ok";

function installFetch() {
  calls = [];
  sessionSeq = 0;
  buyCount = 0;
  buyMode = "ok";
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = typeof init?.body === "string" ? init.body : "";
    calls.push({ url, body });
    if (url.includes("/v1/tax/settings")) return jsonResponse({ status: "pending" });
    if (url.includes("/v1/tax/registrations")) return jsonResponse({ data: [] });
    if (url.includes("/v1/checkout/sessions") && (init?.method || "GET") === "POST") {
      sessionSeq += 1;
      const params = new URLSearchParams(body);
      return jsonResponse({
        id: `cs_test_${sessionSeq}`,
        object: "checkout.session",
        client_secret: `cs_test_${sessionSeq}_secret`,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        livemode: false,
        metadata: Object.fromEntries([...params.entries()].filter(([key]) => key.startsWith("metadata[")).map(([key, value]) => [key.slice(9, -1), value])),
      });
    }
    if (url.includes("/v1/checkout/sessions/")) {
      return jsonResponse({
        id: "cs_test_paid",
        object: "checkout.session",
        livemode: false,
        payment_status: "paid",
        status: "complete",
        amount_total: 5000,
        currency: "usd",
        created: 1,
        payment_intent: "pi_test_paid",
        metadata: { store: "arbor", books: "1", contribution_cents: "0" },
        customer_details: { name: "Test", email: "buyer@example.com" },
        collected_information: { shipping_details: { name: "Test", address: { country: "US", line1: "Main", postal_code: "02108" } } },
        total_details: { amount_tax: 0 },
      });
    }
    if (url.includes("api.easypost.com") && url.endsWith("/buy")) {
      buyCount += 1;
      if (buyMode === "uncertain") return jsonResponse({ id: "shp_a", mode: "test" });
      return jsonResponse({
        id: "shp_a",
        mode: "test",
        tracking_code: "9400",
        postage_label: { label_url: "https://example.com/label.png" },
      });
    }
    if (url.includes("api.easypost.com") && url.includes("/shipments/")) {
      return jsonResponse({
        id: "shp_a",
        mode: "test",
        tracking_code: "9400",
        postage_label: { label_url: "https://example.com/label.png" },
      });
    }
    if (url.includes("api.easypost.com")) {
      return jsonResponse({
        id: "shp_a",
        mode: "test",
        rates: [{ id: "rate_ground", carrier: "USPS", service: "GroundAdvantage", currency: "USD", rate: "4.39" }],
      });
    }
    if (url === "https://example.com/label.png") return new Response(PNG, { headers: { "Content-Type": "image/png" } });
    return jsonResponse({ error: url }, 500);
  });
}

async function resetDb() {
  for (const table of ["orders", "reservations", "admin_sessions", "login_attempts", "stripe_events"]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
  await env.DB.prepare("UPDATE inventory SET supply = NULL, sold = 0, reserved = 0 WHERE id = 1").run();
}

async function call(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Length")) headers.set("Content-Length", String(new TextEncoder().encode(String(init.body)).length));
  return exports.default.fetch(`${ORIGIN}${path}`, { ...init, headers });
}

async function admin(op: string, body: unknown, cookie = "", status = 200) {
  const raw = JSON.stringify(body ?? {});
  const response = await call(`/api/admin/${op}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Arbor-Admin": "1", Cookie: cookie, "Content-Length": String(raw.length) },
    body: raw,
  });
  if (response.status !== status) expect(response.status, await response.clone().text()).toBe(status);
  if (op === "pdf" && status === 200) return response;
  return response;
}

async function signIn() {
  const response = await admin("login", { email: "admin@example.com", password: "pass" });
  const cookie = response.headers.get("Set-Cookie") || "";
  expect(cookie).toContain("arbor_admin=");
  expect(cookie).toContain("HttpOnly");
  expect(cookie).toContain("SameSite=Strict");
  return cookie.split(";")[0];
}

async function signedWebhook(event: unknown, secret = "whsec_local") {
  const payload = JSON.stringify(event);
  const stripe = new Stripe("sk_test_local", { httpClient: Stripe.createFetchHttpClient() });
  const signature = await stripe.webhooks.generateTestHeaderStringAsync({ payload, secret });
  return call("/api/stripe/webhook", {
    method: "POST",
    headers: { "Stripe-Signature": signature, "Content-Length": String(payload.length) },
    body: payload,
  });
}

function paidSession(id: string, books: number, paymentIntent: string) {
  return {
    id,
    created: 1,
    livemode: false,
    payment_status: "paid",
    amount_total: books * 5000 + 100,
    payment_intent: paymentIntent,
    metadata: { store: "arbor", books: String(books), contribution_cents: "100" },
    customer_details: { name: "Test", email: "buyer@example.com" },
    collected_information: {
      shipping_details: books
        ? { name: "Test", address: { country: "US", line1: "Main", city: "Boston", state: "MA", postal_code: "02108" } }
        : null,
    },
  };
}

beforeEach(async () => {
  installFetch();
  await resetDb();
});

describe("checkout", () => {
  it("ignores a browser price and rejects bad orders", async () => {
    expect(() => parseOrder({ books: true })).toThrow();
    for (const order of [{}, { books: true }, { books: -1 }, { books: 21 }, { contributionCents: 99 }, { books: 1, note: "x".repeat(501) }]) {
      const raw = JSON.stringify(order);
      const response = await call("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": String(raw.length) },
        body: raw,
      });
      expect(response.status).toBe(400);
    }
    const parsed = parseOrder({ books: 2, contributionCents: 2500, note: " Thanks ", price: 1 });
    expect(parsed.note).toBe("Thanks");
    const [book, gift] = lineItems(parsed.books, parsed.contribution);
    expect(book.price_data.unit_amount).toBe(5000);
    expect(gift.price_data.unit_amount).toBe(2500);

    await admin("login", { email: "admin@example.com", password: "pass" });
    const cookie = (await admin("login", { email: "admin@example.com", password: "pass" })).headers.get("Set-Cookie")!.split(";")[0];
    await admin("stock", { supply: 5 }, cookie);
    const raw = JSON.stringify({ books: 1, contributionCents: 0, price: 1 });
    const response = await call("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": String(raw.length) },
      body: raw,
    });
    expect(response.status).toBe(200);
    const created = calls.find((item) => item.url.includes("/v1/checkout/sessions") && item.body.includes("unit_amount"));
    expect(created?.body).toContain("[unit_amount]=5000");
    expect(created?.body).not.toContain("[unit_amount]=1");
  });

  it("stays closed when checkout is disabled and refuses a short stock", async () => {
    const closed = await worker.fetch(new Request(`${ORIGIN}/api/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": "11" },
      body: JSON.stringify({ books: 1 }),
    }), { ...env, CHECKOUT_ENABLED: "false" } as WorkerEnv);
    expect(closed.status).toBe(503);
    expect(await closed.json()).toEqual({ error: "Orders are not open yet." });

    const cookie = await signIn();
    await admin("stock", { supply: 1 }, cookie);
    const first = JSON.stringify({ books: 1 });
    expect((await call("/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: first })).status).toBe(200);
    const second = await call("/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: first });
    expect(second.status).toBe(409);
  });
});

describe("webhook and admin", () => {
  it("rejects a bad signature and records a paid session once", async () => {
    const bad = await call("/api/stripe/webhook", {
      method: "POST",
      headers: { "Stripe-Signature": "t=1,v1=nope", "Content-Length": "2" },
      body: "{}",
    });
    expect(bad.status).toBe(400);

    const cookie = await signIn();
    await admin("stock", { supply: 10 }, cookie);
    const event = {
      id: "evt_paid",
      object: "event",
      type: "checkout.session.completed",
      data: { object: paidSession("cs_test_1", 1, "pi_1") },
    };
    expect((await signedWebhook(event)).status).toBe(200);
    expect((await signedWebhook(event)).status).toBe(200);
    const orders = await (await admin("orders", {}, cookie)).json() as { orders: { id: number }[]; supply: number };
    expect(orders.orders).toHaveLength(1);
    expect(orders.supply).toBe(10);
  });

  it("fulfills a quoted label, checks an uncertain purchase, and builds a two-up PDF", async () => {
    await admin("orders", {}, "", 401);
    await admin("login", { email: "admin@example.com", password: "bad" }, "", 401);
    const cookie = await signIn();
    await admin("stock", { supply: 50 }, cookie);

    for (const [index, books] of [1, 1, 2, 1, 0].entries()) {
      const event = {
        id: `evt_${index}`,
        object: "event",
        type: "checkout.session.completed",
        data: { object: paidSession(`cs_test_${index + 1}`, books, `pi_${index + 1}`) },
      };
      expect((await signedWebhook(event)).status).toBe(200);
    }
    const listed = await (await admin("orders", {}, cookie)).json() as { orders: { id: number; books: number; status: string }[] };
    expect(listed.orders).toHaveLength(5);
    const contribution = listed.orders.find((order) => order.books === 0)!;
    const books = listed.orders.filter((order) => order.books > 0).map((order) => order.id);
    await admin("hand", { ids: [contribution.id] }, cookie, 400);
    await admin("hand", { ids: [books[0]] }, cookie);
    await admin("quote", { ids: [books[0]] }, cookie, 400);

    const quoteIds = books.slice(1, 4);
    const quoted = await (await admin("quote", { ids: quoteIds }, cookie)).json() as { quotes: { postage: number; rate: string }[] };
    expect(quoted.quotes[0].postage).toBe(439);
    await admin("buy", { ids: quoteIds }, cookie, 400);

    buyMode = "uncertain";
    await admin("buy", { ids: quoteIds, rates: Object.fromEntries(quoteIds.map((id) => [String(id), quoted.quotes[0].rate])) }, cookie, 400);
    const checking = await (await admin("orders", {}, cookie)).json() as { orders: { id: number; status: string }[] };
    expect(checking.orders.find((order) => order.id === quoteIds[0])?.status).toBe("Checking");
    expect(buyCount).toBe(1);

    buyMode = "ok";
    await admin("check", { ids: [quoteIds[0]] }, cookie);
    expect(buyCount).toBe(1);
    const remaining = quoteIds.slice(1);
    const again = await (await admin("quote", { ids: remaining }, cookie)).json() as { quotes: { id: number; rate: string }[] };
    await admin("buy", { ids: remaining, rates: Object.fromEntries(again.quotes.map((quote) => [String(quote.id), quote.rate])) }, cookie);
    await admin("sent", { ids: quoteIds }, cookie);

    const pdfResponse = await admin("pdf", { ids: quoteIds }, cookie) as Response;
    expect(pdfResponse.headers.get("Content-Disposition")).toContain("shipping-labels.pdf");
    const pdf = await PDFDocument.load(await pdfResponse.arrayBuffer());
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 612, height: 792 });

    await admin("logout", {}, cookie);
    await admin("orders", {}, cookie, 401);
  });

  it("releases stock when a checkout expires and restores it after a full refund", async () => {
    const cookie = await signIn();
    await admin("stock", { supply: 1 }, cookie);
    const raw = JSON.stringify({ books: 1 });
    expect((await call("/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: raw })).status).toBe(200);
    const created = calls.find((item) => item.body.includes("metadata"));
    const hold = new URLSearchParams(created?.body || "").get("metadata[hold]");
    expect((await signedWebhook({
      id: "evt_expired",
      object: "event",
      type: "checkout.session.expired",
      data: { object: { id: "cs_test_1", metadata: { hold } } },
    })).status).toBe(200);
    expect((await call("/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: raw })).status).toBe(200);

    expect((await signedWebhook({
      id: "evt_paid_refund",
      object: "event",
      type: "checkout.session.completed",
      data: { object: paidSession("cs_test_2", 1, "pi_refund") },
    })).status).toBe(200);
    expect((await signedWebhook({
      id: "evt_refund",
      object: "event",
      type: "charge.refunded",
      data: { object: { payment_intent: "pi_refund", refunded: true, amount: 5100, amount_refunded: 5100 } },
    })).status).toBe(200);
    const listed = await (await admin("orders", {}, cookie)).json() as { orders: { status: string }[]; available: number };
    expect(listed.orders[0].status).toBe("Refunded");
    expect(listed.available).toBe(1);
  });
});
