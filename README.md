# A Lifetime of Arboriculture

Website for David M. Anderson’s collected writings on tree care, sales, and leading a crew. The site introduces David and the book, with a separate test checkout and family fulfillment dashboard.

**Public domain** — [lifetimeofarboriculture.com](https://lifetimeofarboriculture.com)

The public build shows the book, contents, author biography, price, and contact details. Orders and contributions are closed. The Python application supports Stripe sandbox payments and EasyPost test labels only.

## Preview the public site

From the project root with Python 3.13 and Node.js 22 installed, run

```sh
python3 scripts/build_public.py
python3 scripts/check_frontend.py
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open http://127.0.0.1:8000. Rebuild after edits. The build replaces the generated dist directory and copies only selected files. Never serve the repository root with a generic file server.

## Run the test store

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python configure_admin.py
```

Add Stripe sandbox values for `STRIPE_PK` and `STRIPE_SK` to the local `.env` created by the login script. Run `python server.py` and open http://127.0.0.1:8765. See [ADMIN.md](ADMIN.md) for webhook forwarding, parcel measurements, label printing, and order recovery.

Keep credentials, customer data, downloaded labels, and the source manuscript private. The local SQLite store lives in `.orders/`. The site uses plain HTML, CSS, and JavaScript. Edit the root pages and files in `css/` and `js/`. The earlier designs in `drafts/` are excluded from deployment.

## Checks

GitHub Actions runs on pull requests, pushes to main, and manual runs. The backend tests use temporary storage, synthetic orders, and simulated carrier responses. No payment or shipping credentials are needed.

```sh
python -m pip install ruff==0.14.10 playwright==1.56.0
python -m playwright install chromium
ruff check --select E9,F .
for file in js/*.js drafts/*.js; do node --check "$file" || exit 1; done
python -m unittest discover -v
python scripts/build_public.py
python scripts/check_frontend.py
python scripts/smoke.py
```

The E2E job uses Ubuntu 24.04 for compatibility with Playwright 1.56. The browser tests cover the public contents accordion, author navigation, and availability message at phone and desktop widths. Payment and shipping integrations still require separate sandbox testing.

## Cloudflare deployment

GitHub Actions passes the same public artifact from the frontend job to Chromium and Wrangler. Pull requests run checks only. After a successful release the workflow checks both HTTPS homepages for the book title and closed ordering notice. A failed post-deploy check requires manual review and does not roll back the release. The Worker configuration targets the apex and www domains. Review existing DNS records before connecting either hostname. Preserve mail and verification records.

1. Activate the domain in the intended Cloudflare account. Check that both hostnames are available for the Worker.
2. In GitHub, create a production environment restricted to the main branch with secrets `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Use the [Cloudflare Workers token instructions](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/) and restrict it to the intended account and zone. Keep the token out of pull requests and the repository.
3. After reviewing the public artifact, set the **repository variable** `CLOUDFLARE_DEPLOY` to `true`. Run CI manually on main for the first release. Subsequent successful main pushes deploy automatically. Remove the variable to pause future releases.

Only dist is published. The dashboard, test checkout, manuscript, and database stay out of the deployment. Live ordering requires a separate production backend with durable storage, inventory enforcement, verified webhooks, and live credentials. See [the fulfillment notes](ADMIN.md) before enabling sales.
