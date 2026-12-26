import Stripe from "stripe";
import { Env, stripeSecret } from "./env";

export function stripeClient(env: Env): Stripe {
  return new Stripe(stripeSecret(env), {
    httpClient: Stripe.createFetchHttpClient(),
  });
}

let taxCache = { checked: 0, ready: false };

export async function taxReady(env: Env): Promise<boolean> {
  if (taxCache.checked && Date.now() - taxCache.checked < 60_000) return taxCache.ready;
  const stripe = stripeClient(env);
  const settings = await stripe.tax.settings.retrieve();
  const registrations = await stripe.tax.registrations.list({ status: "active", limit: 1 });
  const ready = settings.status === "active" && registrations.data.length > 0;
  taxCache = { checked: Date.now(), ready };
  return ready;
}
