# A Lifetime of Arboriculture

Website for David M. Anderson’s collected writings on tree care, sales, and leading a crew. The site introduces David and the book. Checkout and the family dashboard run on one Cloudflare Worker.

**Public domain** — [lifetimeofarboriculture.com](https://lifetimeofarboriculture.com)

The public pages show the book, contents, author biography, price, and contact details. Orders and contributions stay closed until `CHECKOUT_ENABLED` is `true` and the public pages are rebuilt with the order links.

## Preview the public site

From the project root with Python 3.13 and Node.js 22 installed, run

```sh
python3 scripts/build_public.py
python3 scripts/check_frontend.py
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open http://127.0.0.1:8000. Rebuild after edits. While `CHECKOUT_ENABLED` is unset or `false`, the build keeps the closed order wording and does not link to checkout. The checkout page is still built, with `noindex`, so a test purchase can be made directly. Never serve the repository root with a generic file server.

## Run the Worker locally

```sh
npm ci
python3 scripts/build_public.py
npx wrangler d1 migrations apply arbor --local
npx wrangler dev
```

Put local secrets in `.dev.vars`, which stays out of git. Test mode uses `STRIPE_SK`, `STRIPE_PK`, `STRIPE_WEBHOOK_SECRET`, and `EASYPOST_TEST_KEY`. Keep `STORE_MODE=test`, `CHECKOUT_ENABLED=false`, and `MEDIA_MAIL_ELIGIBLE=false` until the matching go-live step. The older Python server remains in the repo and is no longer what the public site uses.

See [ADMIN.md](ADMIN.md) for dashboard login, parcels, labels, and the Stripe webhook.

Keep credentials, customer data, downloaded labels, and the source manuscript private. Label images live in the private R2 bucket `arbor-labels`. Orders and inventory live in the D1 database `arbor`.

## Checks

GitHub Actions runs on pull requests, pushes to main, and manual runs. Worker tests mock Stripe and EasyPost. No payment or shipping credentials are needed.

```sh
npm ci
npm test
python -m pip install ruff==0.14.10 playwright==1.56.0
python -m playwright install chromium
ruff check --select E9,F .
for file in js/*.js drafts/*.js; do node --check "$file" || exit 1; done
python scripts/build_public.py
python scripts/check_frontend.py
python scripts/smoke.py
```

The E2E job uses Ubuntu 24.04 for compatibility with Playwright 1.56. The browser tests cover the public contents accordion, author navigation, and availability message at phone and desktop widths.

## Cloudflare deployment

GitHub Actions passes the same public artifact from the frontend job to Chromium and Wrangler. Pull requests run checks only. The deploy job stays off until the repository variable `CLOUDFLARE_DEPLOY` is `true`. After a successful release the workflow checks both HTTPS homepages for the book title and closed ordering notice. A failed post-deploy check requires manual review and does not roll back the release.

1. Activate the domain in the intended Cloudflare account. The Worker is named `lifetime-of-arboriculture` and serves the apex and www domains.
2. In GitHub, create a production environment restricted to the main branch with secrets `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Use the [Cloudflare Workers token instructions](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/) and restrict it to the intended account and zone. Keep the token out of pull requests and the repository.
3. After the Worker, D1, and R2 changes are on `main` and a test purchase has passed, set the **repository variable** `CLOUDFLARE_DEPLOY` to `true`. Leave it off until then.

The deploy job applies D1 migrations and then deploys the Worker. Do not put secrets, the manuscript PDF, or `.orders` in `dist` or git.
