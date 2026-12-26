# Family fulfillment dashboard

The dashboard is served by the Cloudflare Worker at `/admin`. Test mode uses Stripe test payments and EasyPost test labels. Live keys stay unset until the test purchase has passed.

## Sign in

Open `/admin` and sign in with the family email and password. The Worker stores a hash of the session token, and the session lasts eight hours. Login is limited to 8 attempts per IP address per 5 minutes.

The existing password hash stays in the Worker secret `ADMIN_HASH`, with the email in `ADMIN_EMAIL`. Do not put either value in git.

## Settings

Set these on the Worker, not in the repository:

- `STORE_MODE`: `test` or `live`
- `CHECKOUT_ENABLED`: `false` until public ordering opens. While it is false, checkout returns `Orders are not open yet.`
- Test keys: `STRIPE_PK`, `STRIPE_SK`, `STRIPE_WEBHOOK_SECRET`, `EASYPOST_TEST_KEY`
- Live keys: `STRIPE_PROD_PK`, `STRIPE_PROD_SK`, `STRIPE_PROD_WEBHOOK_SECRET`, `EASYPOST_PROD_KEY`
- `SHIP_FROM_JSON`, `PARCELS_JSON`, and `MEDIA_MAIL_ELIGIBLE`

The Worker refuses checkout if the Stripe or EasyPost key prefix does not match `STORE_MODE`. A live Stripe secret may start with `sk_live_` or `rk_live_`.

## Stripe webhook

Create a webhook for the deployed Worker and subscribe to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, and `charge.refunded`. Save that endpoint's signing secret on the Worker. Do not reuse the local Stripe CLI secret.

The success page can also record a paid session. Duplicate deliveries do not create a second order. A full refund in the Stripe Dashboard marks the order `Refunded` and returns the books to available stock.

## Parcels

Use measured packed dimensions in inches and total weight in ounces. The sample values below are not confirmed measurements.

```
SHIP_FROM_JSON={"name":"Sender name","street1":"123 Example St","city":"Boston","state":"MA","zip":"02108","country":"US"}
PARCELS_JSON={"1":{"length":12,"width":9,"height":1,"weight":15},"2":{"length":12,"width":9,"height":2,"weight":29}}
MEDIA_MAIL_ELIGIBLE=false
```

Test quotes may use quantities 1 and 2. Live label purchase stays blocked until every quantity from 1 through 20 has a measured parcel. Leave Media Mail off until the finished book is confirmed eligible.

## Packing

Select paid orders and mark them hand-delivered, or review postage and buy labels. The PDF has two labels per US Letter sheet. Print single-sided at actual size. Test mode prints `TEST ONLY` on the sheet. Download saved labels under Labels to print or Mailed. Mark mailed after handing packages to USPS.

If a purchase is interrupted, use Check purchases. That retrieves the original shipment and does not buy again.

Inventory reserves books when a book checkout starts, releases them if Stripe expires the session, and refuses checkout when supply is unset or too low. A paid order is always saved. If stock is short when payment arrives, the order status is `Needs review`.
