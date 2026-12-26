import { scryptSync } from "node:crypto";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const digest = scryptSync("pass", Buffer.from("73616c74", "hex"), 64, {
  N: 32768,
  r: 8,
  p: 1,
  maxmem: 64 * 1024 * 1024,
}).toString("hex");

export default defineConfig({
  test: { setupFiles: ["./test/apply-migrations.ts"] },
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations("./migrations"),
          STORE_MODE: "test",
          CHECKOUT_ENABLED: "true",
          MEDIA_MAIL_ELIGIBLE: "true",
          STRIPE_SK: "sk_test_local",
          STRIPE_PK: "pk_test_local",
          STRIPE_WEBHOOK_SECRET: "whsec_local",
          EASYPOST_TEST_KEY: "EZTKlocal",
          ADMIN_EMAIL: "admin@example.com",
          ADMIN_HASH: `73616c74:${digest}`,
          SHIP_FROM_JSON: JSON.stringify({ name: "Sender", street1: "Main", city: "Boston", state: "MA", zip: "02108", country: "US" }),
          PARCELS_JSON: JSON.stringify({
            1: { weight: 15, height: 1, length: 12, width: 9 },
            2: { weight: 29, height: 2, length: 12, width: 9 },
          }),
        },
      },
    })),
  ],
});
