declare namespace Cloudflare {
  interface Env {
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

  interface GlobalProps {
    mainModule: typeof import("./src/index");
  }
}
