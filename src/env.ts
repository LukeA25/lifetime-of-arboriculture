export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  LABELS: R2Bucket;
  STORE_MODE: string;
  CHECKOUT_ENABLED: string;
  MEDIA_MAIL_ELIGIBLE: string;
  STRIPE_SK?: string;
  STRIPE_PK?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_PROD_SK?: string;
  STRIPE_PROD_PK?: string;
  STRIPE_PROD_WEBHOOK_SECRET?: string;
  EASYPOST_TEST_KEY?: string;
  EASYPOST_PROD_KEY?: string;
  ADMIN_EMAIL?: string;
  ADMIN_HASH?: string;
  SHIP_FROM_JSON?: string;
  PARCELS_JSON?: string;
  TEST_MIGRATIONS?: { name: string; queries: string[] }[];
}

export const BOOK_AMOUNT_CENTS = 5000;
export const BOOK_NAME = "A Lifetime of Arboriculture";
export const BOOK_DESCRIPTION = "Paperback collection of published works by David M. Anderson";
export const CONTRIBUTION_NAME = "Contribution to David's care";
export const MAX_BOOKS = 20;
export const MIN_CONTRIBUTION_CENTS = 100;
export const MAX_CONTRIBUTION_CENTS = 1_000_000;
export const MAX_NOTE = 500;
export const TAX_CODE_BOOK = "txcd_35010000";
export const TAX_CODE_NONTAXABLE = "txcd_00000000";

export function storeMode(env: Env): "test" | "live" {
  if (env.STORE_MODE === "test" || env.STORE_MODE === "live") return env.STORE_MODE;
  throw new Error("STORE_MODE must be test or live.");
}

export function stripeSecret(env: Env): string {
  const mode = storeMode(env);
  const key = mode === "live" ? env.STRIPE_PROD_SK || "" : env.STRIPE_SK || "";
  const ok = mode === "live" ? key.startsWith("sk_live_") || key.startsWith("rk_live_") : key.startsWith("sk_test_");
  if (!ok) throw new Error("Stripe secret key does not match STORE_MODE.");
  return key;
}

export function stripePublishable(env: Env): string {
  const mode = storeMode(env);
  const key = mode === "live" ? env.STRIPE_PROD_PK || "" : env.STRIPE_PK || "";
  const ok = mode === "live" ? key.startsWith("pk_live_") : key.startsWith("pk_test_");
  if (!ok) throw new Error("Stripe publishable key does not match STORE_MODE.");
  return key;
}

export function webhookSecret(env: Env): string {
  return storeMode(env) === "live" ? env.STRIPE_PROD_WEBHOOK_SECRET || "" : env.STRIPE_WEBHOOK_SECRET || "";
}

export function easypostKey(env: Env): string {
  const mode = storeMode(env);
  const key = mode === "live" ? env.EASYPOST_PROD_KEY || "" : env.EASYPOST_TEST_KEY || "";
  const ok = mode === "live" ? key.startsWith("EZAK") : key.startsWith("EZTK");
  if (!ok) throw new Error("EasyPost key does not match STORE_MODE.");
  return key;
}

export function checkoutOpen(env: Env): boolean {
  return env.CHECKOUT_ENABLED === "true";
}
