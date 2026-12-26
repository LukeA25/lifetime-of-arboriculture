# Family fulfillment dashboard

This local build uses test Stripe payments and test USPS labels only. Keep the working directory private. Serve it with the project server, never a generic static directory server.

## Local setup

Configure one local login per installation. The email and salted scrypt hash live in the ignored .env file. Keep that file and .orders/ out of source control. To change the login, run `.venv/bin/python configure_admin.py` and restart the server.

On a fresh machine, create a Python virtual environment named .venv and install dependencies with `.venv/bin/python -m pip install -r requirements.txt`. Set STRIPE_PK and STRIPE_SK to test keys in .env, then configure the login.

Run `.venv/bin/python server.py` and open http://127.0.0.1:8765/admin. Restart after any .env edit. Sessions last eight hours or until the server restarts.

## Stripe test orders

For reliable order capture, use a signed Stripe webhook. With Stripe CLI installed and signed into the same sandbox, run

    stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded --forward-to http://127.0.0.1:8765/api/stripe/webhook

Put the listener's whsec_ signing secret in STRIPE_WEBHOOK_SECRET in .env and restart the Python server. Keep the listener running. New paid sessions from this checkout also get recorded when the confirmation page retrieves them. Duplicate events are safe. Earlier orders without the store marker are excluded. The dashboard does not reconcile refunds or send tracking emails.

## EasyPost

In the EasyPost Dashboard under Account Settings → API Keys, copy a Test key into EASYPOST_TEST_KEY in .env. Keep credentials on the server. Never send them through chat or include them in browser scripts.

Use one line per setting. These are illustrative values only. Replace the sender and use measured packed dimensions in inches and total weight in ounces. Add a parcel entry for each supported quantity from 1 through 20. Missing packages stop quoting.

    SHIP_FROM_JSON={"name":"Sender name","street1":"123 Example St","city":"Boston","state":"MA","zip":"02108","country":"US"}
    PARCELS_JSON={"1":{"length":12,"width":9,"height":1,"weight":15},"2":{"length":12,"width":9,"height":2,"weight":29}}
    MEDIA_MAIL_ELIGIBLE=false

After confirming USPS eligibility for the finished book and enclosures, change MEDIA_MAIL_ELIGIBLE to true to compare Media Mail and Ground Advantage. The lowest eligible returned USPS price is used.

## Packing

Open an order to check its address, customer note and quantity. Select paid orders and mark them hand-delivered, or review postage and confirm the test labels. The PDF has two rotated labels per US Letter sheet. Print single-sided at actual size. Download saved labels under Labels to print or Mailed. Mark mailed after handing packages to USPS.

For interrupted purchases, refresh and check the Check purchases filter. This retrieves the original shipment without purchasing again. If the carrier has no label, reconcile it in EasyPost before making any changes. Successfully saved labels remain available separately.

Inventory is a planning counter only. It deducts all paid book quantities from cumulative supply. It does not reserve units or prevent overselling. This local build has no live checkout or production label mode. Before launch, implement atomic stock reservations and expiry, deploy behind HTTPS with persistent private storage and backups, rotate the login, configure live payment and shipping credentials separately and verify the entire workflow.
