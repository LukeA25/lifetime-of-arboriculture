import {
  BOOK_AMOUNT_CENTS,
  BOOK_DESCRIPTION,
  BOOK_NAME,
  CONTRIBUTION_NAME,
  Env,
  MAX_BOOKS,
  MAX_CONTRIBUTION_CENTS,
  MAX_NOTE,
  MIN_CONTRIBUTION_CENTS,
  TAX_CODE_BOOK,
  TAX_CODE_NONTAXABLE,
  checkoutOpen,
  storeMode,
  stripePublishable,
} from "./env";
import { HttpError, json, publicOrigin, readJson } from "./http";
import { stripeClient, taxReady } from "./stripe";

type SessionLike = {
  id: string;
  created: number;
  livemode: boolean;
  payment_status: string;
  amount_total: number | null;
  payment_intent?: string | { id: string } | null;
  metadata?: Record<string, string> | null;
  customer_details?: { name?: string | null; email?: string | null } | null;
  collected_information?: { shipping_details?: { name?: string | null; address?: Record<string, string> | null } | null } | null;
  shipping_details?: { name?: string | null; address?: Record<string, string> | null } | null;
  status?: string | null;
  currency?: string | null;
  total_details?: { amount_tax?: number | null } | null;
};

export function parseOrder(body: unknown): { books: number; contribution: number; note: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "The order could not be read.");
  }
  const data = body as Record<string, unknown>;
  const books = data.books ?? 0;
  const contribution = data.contributionCents ?? 0;
  const rawNote = data.note ?? "";
  if (typeof books !== "number" || typeof contribution !== "number" || !Number.isInteger(books) || !Number.isInteger(contribution)) {
    throw new HttpError(400, "The order could not be read.");
  }
  if (rawNote !== null && typeof rawNote !== "string") throw new HttpError(400, "The note could not be read.");
  const note = (rawNote ?? "").trim();
  if (note.length > MAX_NOTE) throw new HttpError(400, `Keep the note under ${MAX_NOTE} characters.`);
  if (note.includes("\0")) throw new HttpError(400, "The note could not be read.");
  if (books < 0 || books > MAX_BOOKS) throw new HttpError(400, `Choose up to ${MAX_BOOKS} books.`);
  if (contribution && (contribution < MIN_CONTRIBUTION_CENTS || contribution > MAX_CONTRIBUTION_CENTS)) {
    throw new HttpError(400, "Enter a contribution from $1 to $10,000.");
  }
  if (!books && !contribution) throw new HttpError(400, "Add a book or a contribution to continue.");
  return { books, contribution, note };
}

export function lineItems(books: number, contribution: number) {
  const items = [];
  if (books) {
    items.push({
      quantity: books,
      price_data: {
        currency: "usd",
        unit_amount: BOOK_AMOUNT_CENTS,
        tax_behavior: "exclusive" as const,
        product_data: {
          name: BOOK_NAME,
          description: BOOK_DESCRIPTION,
          tax_code: TAX_CODE_BOOK,
        },
      },
    });
  }
  if (contribution) {
    items.push({
      quantity: 1,
      price_data: {
        currency: "usd",
        unit_amount: contribution,
        tax_behavior: "exclusive" as const,
        product_data: {
          name: CONTRIBUTION_NAME,
          tax_code: TAX_CODE_NONTAXABLE,
        },
      },
    });
  }
  return items;
}

async function releaseExpired(env: Env, now: number) {
  await env.DB.batch([
    env.DB.prepare("UPDATE reservations SET state = 'released' WHERE state = 'active' AND expires < ?").bind(now),
    env.DB.prepare(`UPDATE inventory SET reserved = (
      SELECT COALESCE(SUM(books), 0) FROM reservations WHERE state = 'active'
    ) WHERE id = 1`),
  ]);
}

export async function reserveStock(env: Env, holdId: string, books: number, expires: number) {
  const now = Math.floor(Date.now() / 1000);
  await releaseExpired(env, now);
  const results = await env.DB.batch([
    env.DB.prepare(`UPDATE inventory SET reserved = reserved + ?
      WHERE id = 1 AND supply IS NOT NULL AND sold + reserved + ? <= supply`).bind(books, books),
    env.DB.prepare(`INSERT INTO reservations (sid, books, expires, state)
      SELECT ?, ?, ?, 'active' WHERE changes() > 0`).bind(holdId, books, expires),
  ]);
  const reserved = results[0].meta.changes === 1;
  const inserted = results[1].meta.changes === 1;
  if (!reserved || !inserted) {
    if (reserved && !inserted) {
      await env.DB.prepare("UPDATE inventory SET reserved = reserved - ? WHERE id = 1 AND reserved >= ?").bind(books, books).run();
    }
    const stock = await env.DB.prepare("SELECT supply FROM inventory WHERE id = 1").first<{ supply: number | null }>();
    if (!stock || stock.supply === null) throw new HttpError(409, "Inventory is not set.");
    throw new HttpError(409, "Not enough books are available.");
  }
}

async function releaseHold(env: Env, holdId: string) {
  const row = await env.DB.prepare("SELECT books, state FROM reservations WHERE sid = ?").bind(holdId).first<{ books: number; state: string }>();
  if (!row || row.state !== "active") return;
  await env.DB.batch([
    env.DB.prepare("UPDATE reservations SET state = 'released' WHERE sid = ? AND state = 'active'").bind(holdId),
    env.DB.prepare("UPDATE inventory SET reserved = reserved - ? WHERE id = 1 AND reserved >= ?").bind(row.books, row.books),
  ]);
}

export async function releaseSession(env: Env, sessionId: string) {
  await releaseHold(env, sessionId);
}

function paymentIntentId(session: SessionLike): string {
  const value = session.payment_intent;
  if (!value) return "";
  return typeof value === "string" ? value : value.id;
}

export async function recordOrder(env: Env, session: SessionLike) {
  const mode = storeMode(env);
  const metadata = session.metadata || {};
  const paidMode = mode === "live" ? session.livemode === true : session.livemode === false;
  if (!paidMode || session.payment_status !== "paid" || metadata.store !== "arbor") return;

  const existing = await env.DB.prepare("SELECT id FROM orders WHERE sid = ?").bind(session.id).first();
  if (existing) return;

  const books = Number(metadata.books || 0);
  const contribution = Number(metadata.contribution_cents || 0);
  const customer = session.customer_details || {};
  const dest = session.collected_information?.shipping_details || session.shipping_details || {};
  const hold = metadata.hold || "";
  const reservation = books
    ? await env.DB.prepare("SELECT sid, books, state FROM reservations WHERE sid = ? OR sid = ?")
      .bind(session.id, hold || session.id)
      .first<{ sid: string; books: number; state: string }>()
    : null;

  let status = books ? "Ready" : "Contribution";
  let soldDelta = 0;
  let reservedDelta = 0;
  if (books) {
    if (reservation?.state === "active") {
      soldDelta = books;
      reservedDelta = books;
    } else {
      const stock = await env.DB.prepare("SELECT supply, sold, reserved FROM inventory WHERE id = 1").first<{
        supply: number | null;
        sold: number;
        reserved: number;
      }>();
      const available = stock && stock.supply !== null ? stock.supply - stock.sold - stock.reserved : 0;
      if (available >= books) soldDelta = books;
      else status = "Needs review";
    }
  }

  const inserted = await env.DB.prepare(`INSERT INTO orders
      (sid, created, name, email, address, books, paid, contribution, note, status, mode, payment_intent)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(sid) DO NOTHING`).bind(
      session.id,
      session.created,
      dest.name || customer.name || "Customer",
      customer.email || "",
      JSON.stringify(dest.address || {}),
      books,
      session.amount_total || 0,
      contribution,
      metadata.note || "",
      status,
      mode,
      paymentIntentId(session),
    ).run();
  if (inserted.meta.changes !== 1) return;

  const statements = [];
  if (soldDelta || reservedDelta) {
    statements.push(
      env.DB.prepare("UPDATE inventory SET sold = sold + ?, reserved = reserved - ? WHERE id = 1").bind(soldDelta, reservedDelta),
    );
  }
  if (reservation?.state === "active") {
    statements.push(env.DB.prepare("UPDATE reservations SET state = 'sold' WHERE sid = ? AND state = 'active'").bind(reservation.sid));
  }
  if (statements.length) await env.DB.batch(statements);
}

export async function refundCharge(env: Env, charge: { payment_intent?: string | { id: string } | null; refunded?: boolean; amount?: number; amount_refunded?: number }) {
  const full = charge.refunded === true || (charge.amount != null && charge.amount_refunded != null && charge.amount_refunded >= charge.amount);
  if (!full) return;
  const intent = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
  if (!intent) return;
  const order = await env.DB.prepare("SELECT id, books, status FROM orders WHERE payment_intent = ?").bind(intent).first<{
    id: number;
    books: number;
    status: string;
  }>();
  if (!order || order.status === "Refunded") return;
  const statements = [env.DB.prepare("UPDATE orders SET status = 'Refunded' WHERE id = ? AND status != 'Refunded'").bind(order.id)];
  if (order.books > 0 && order.status !== "Needs review") {
    statements.push(env.DB.prepare("UPDATE inventory SET sold = sold - ? WHERE id = 1 AND sold >= ?").bind(order.books, order.books));
  }
  await env.DB.batch(statements);
}

export async function configResponse(env: Env): Promise<Response> {
  try {
    const publishableKey = stripePublishable(env);
    return json(200, {
      publishableKey,
      testMode: storeMode(env) === "test",
      taxReady: await taxReady(env),
    });
  } catch {
    return json(500, { error: "Checkout is not configured." });
  }
}

export async function createCheckout(request: Request, env: Env): Promise<Response> {
  if (!checkoutOpen(env)) return json(503, { error: "Orders are not open yet." });
  let books = 0;
  let contribution = 0;
  let note = "";
  try {
    const parsed = parseOrder(await readJson(request, 8192));
    books = parsed.books;
    contribution = parsed.contribution;
    note = parsed.note;
  } catch (error) {
    if (error instanceof HttpError) return json(error.status, { error: error.message });
    return json(400, { error: "The order could not be read." });
  }

  let origin: string;
  try {
    origin = publicOrigin(request);
  } catch (error) {
    if (error instanceof HttpError) return json(error.status, { error: error.message });
    throw error;
  }

  const holdId = books ? crypto.randomUUID() : "";
  const expires = Math.floor(Date.now() / 1000) + 24 * 60 * 60;
  if (books) {
    try {
      await reserveStock(env, holdId, books, expires);
    } catch (error) {
      if (error instanceof HttpError) return json(error.status, { error: error.message });
      throw error;
    }
  }

  const metadata: Record<string, string> = {
    store: "arbor",
    books: String(books),
    contribution_cents: String(contribution),
  };
  if (note) metadata.note = note;
  if (holdId) metadata.hold = holdId;

  try {
    const stripe = stripeClient(env);
    const params: StripeCheckout = {
      mode: "payment",
      ui_mode: "form",
      allowed_payment_method_types: ["card"],
      wallet_options: { link: { display: "never" } },
      line_items: lineItems(books, contribution),
      return_url: `${origin}/success.html?session_id={CHECKOUT_SESSION_ID}`,
      metadata,
      payment_intent_data: { metadata },
    };
    if (books) params.shipping_address_collection = { allowed_countries: ["US"] };
    if (await taxReady(env)) params.automatic_tax = { enabled: true };
    const session = await stripe.checkout.sessions.create(params as never);
    if (!session.client_secret) {
      if (holdId) await releaseHold(env, holdId);
      return json(502, { error: "Stripe could not start checkout." });
    }
    if (holdId) {
      await env.DB.prepare("UPDATE reservations SET sid = ?, expires = ? WHERE sid = ?")
        .bind(session.id, session.expires_at || expires, holdId)
        .run();
    }
    return json(200, { clientSecret: session.client_secret });
  } catch (error) {
    if (holdId) await releaseHold(env, holdId);
    const detail = error instanceof Error ? error.message : "";
    return json(502, { error: "Stripe could not start checkout.", detail });
  }
}

type StripeCheckout = {
  mode: "payment";
  ui_mode: string;
  allowed_payment_method_types: string[];
  wallet_options: { link: { display: string } };
  line_items: ReturnType<typeof lineItems>;
  return_url: string;
  metadata: Record<string, string>;
  payment_intent_data: { metadata: Record<string, string> };
  shipping_address_collection?: { allowed_countries: string[] };
  automatic_tax?: { enabled: boolean };
};

export async function sessionStatus(request: Request, env: Env): Promise<Response> {
  const sessionId = new URL(request.url).searchParams.get("session_id") || "";
  if (!sessionId.startsWith("cs_")) return json(400, { error: "Missing checkout session." });
  try {
    const session = await stripeClient(env).checkout.sessions.retrieve(sessionId);
    await recordOrder(env, session as unknown as SessionLike);
    const metadata = session.metadata || {};
    const books = Number(metadata.books || 0);
    return json(200, {
      test_mode: !session.livemode,
      books,
      books_cents: books * BOOK_AMOUNT_CENTS,
      contribution_cents: Number(metadata.contribution_cents || 0),
      note: metadata.note || "",
      tax_cents: session.total_details?.amount_tax || 0,
      status: session.status,
      payment_status: session.payment_status,
      amount_total: session.amount_total,
      currency: session.currency,
    });
  } catch {
    return json(404, { error: "Checkout session not found." });
  }
}

export async function handleWebhook(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return json(405, {});
  const secret = webhookSecretSafe(env);
  if (!secret) return json(503, {});
  const raw = await request.text();
  let event: { id: string; type: string; data: { object: Record<string, unknown> } };
  try {
    event = await stripeClient(env).webhooks.constructEventAsync(
      raw,
      request.headers.get("Stripe-Signature") || "",
      secret,
    ) as unknown as typeof event;
  } catch {
    return json(400, {});
  }
  const seen = await env.DB.prepare("INSERT INTO stripe_events (id, created) VALUES (?, ?) ON CONFLICT(id) DO NOTHING")
    .bind(event.id, Math.floor(Date.now() / 1000))
    .run();
  if (seen.meta.changes !== 1) return json(200, {});
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    await recordOrder(env, event.data.object as unknown as SessionLike);
  } else if (event.type === "checkout.session.expired") {
    const object = event.data.object;
    const id = String(object.id || "");
    const metadata = (object.metadata || {}) as Record<string, string>;
    if (id) await releaseSession(env, id);
    if (metadata.hold) await releaseSession(env, metadata.hold);
  } else if (event.type === "charge.refunded") {
    await refundCharge(env, event.data.object as { payment_intent?: string; refunded?: boolean; amount?: number; amount_refunded?: number });
  }
  return json(200, {});
}

function webhookSecretSafe(env: Env): string {
  try {
    return storeMode(env) === "live" ? env.STRIPE_PROD_WEBHOOK_SECRET || "" : env.STRIPE_WEBHOOK_SECRET || "";
  } catch {
    return "";
  }
}
