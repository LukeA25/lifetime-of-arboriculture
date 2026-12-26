import { Env, easypostKey, storeMode } from "./env";
import { HttpError } from "./http";

export async function easypost(env: Env, path: string, payload?: unknown): Promise<Record<string, unknown>> {
  const key = easypostKey(env);
  const response = await fetch(`https://api.easypost.com/v2/shipments${path}`, {
    method: payload === undefined ? "GET" : "POST",
    headers: {
      Authorization: `Basic ${btoa(`${key}:`)}`,
      "Content-Type": "application/json",
    },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  if (!response.ok) throw new HttpError(400, `EasyPost returned ${response.status}. Check credentials and shipment details.`);
  const result = await response.json() as Record<string, unknown>;
  const expected = storeMode(env) === "live" ? "production" : "test";
  if (result.mode !== expected) throw new HttpError(400, "EasyPost shipment mode does not match STORE_MODE.");
  return result;
}

export function parcelsReady(env: Env): boolean {
  let parcels: Record<string, { weight?: number; length?: number; width?: number; height?: number }>;
  try {
    parcels = JSON.parse(env.PARCELS_JSON || "{}");
  } catch {
    return false;
  }
  for (let quantity = 1; quantity <= 20; quantity++) {
    const parcel = parcels[String(quantity)];
    if (!parcel || !parcel.weight || !parcel.length || !parcel.width || !parcel.height) return false;
  }
  return true;
}
