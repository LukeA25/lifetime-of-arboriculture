#!/usr/bin/env python3
"""Local static server with Stripe test Checkout. Secret key stays on the server."""

from __future__ import annotations

import json
import os
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import stripe
import fulfillment

ROOT = Path(__file__).resolve().parent
PORT = int(os.environ.get("PORT", "8765"))
BOOK_AMOUNT_CENTS = 5000
BOOK_NAME = "A Lifetime of Arboriculture"
BOOK_DESCRIPTION = "Paperback collection of published works by David M. Anderson"
CONTRIBUTION_NAME = "Contribution to David's care"
MAX_BOOKS = 20
MIN_CONTRIBUTION_CENTS = 100
MAX_CONTRIBUTION_CENTS = 1_000_000
MAX_NOTE = 500
PRIVATE_SUFFIXES = {".pdf", ".py", ".md"}

# Stripe Tax codes. Books are taxed where the buyer's state taxes them.
# Contributions use the "Nontaxable" code, so they are never taxed.
TAX_CODE_BOOK = "txcd_35010000"
TAX_CODE_NONTAXABLE = "txcd_00000000"
_tax_cache = {"checked": 0.0, "ready": False}


def load_env() -> None:
    env_path = ROOT / ".env"
    if not env_path.exists():
        return
    for raw in env_path.read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def require_test_secret() -> str:
    secret = os.environ.get("STRIPE_SK", "")
    if not secret.startswith("sk_test_"):
        raise RuntimeError("STRIPE_SK must be a Stripe test secret key.")
    return secret


def require_test_publishable() -> str:
    publishable = os.environ.get("STRIPE_PK", "")
    if not publishable.startswith("pk_test_"):
        raise RuntimeError("STRIPE_PK must be a Stripe test publishable key.")
    return publishable


def tax_ready() -> bool:
    """True once Stripe Tax has a business address and at least one registration.

    Until then Stripe either rejects automatic tax or calculates $0.
    """
    if time.monotonic() - _tax_cache["checked"] < 60 and _tax_cache["checked"]:
        return _tax_cache["ready"]
    ready = stripe.tax.Settings.retrieve().status == "active" and bool(
        stripe.tax.Registration.list(status="active", limit=1).data
    )
    _tax_cache.update(checked=time.monotonic(), ready=ready)
    return ready


def parse_order(body: object) -> tuple[int, int, str]:
    """Validate the order. The price of a book is never taken from the browser."""
    if not isinstance(body, dict):
        raise ValueError("The order could not be read.")
    books = body.get("books", 0)
    contribution = body.get("contributionCents", 0)
    note = body.get("note", "")
    if type(books) is not int or type(contribution) is not int:
        raise ValueError("The order could not be read.")
    if note is None:
        note = ""
    if not isinstance(note, str):
        raise ValueError("The note could not be read.")
    note = note.strip()
    if len(note) > MAX_NOTE:
        raise ValueError(f"Keep the note under {MAX_NOTE} characters.")
    if "\x00" in note:
        raise ValueError("The note could not be read.")
    if not 0 <= books <= MAX_BOOKS:
        raise ValueError(f"Choose up to {MAX_BOOKS} books.")
    if contribution and not MIN_CONTRIBUTION_CENTS <= contribution <= MAX_CONTRIBUTION_CENTS:
        raise ValueError("Enter a contribution from $1 to $10,000.")
    if not books and not contribution:
        raise ValueError("Add a book or a contribution to continue.")
    return books, contribution, note


def line_items(books: int, contribution: int) -> list[dict]:
    items = []
    if books:
        items.append({
            "quantity": books,
            "price_data": {
                "currency": "usd",
                "unit_amount": BOOK_AMOUNT_CENTS,
                "tax_behavior": "exclusive",
                "product_data": {
                    "name": BOOK_NAME,
                    "description": BOOK_DESCRIPTION,
                    "tax_code": TAX_CODE_BOOK,
                },
            },
        })
    if contribution:
        items.append({
            "quantity": 1,
            "price_data": {
                "currency": "usd",
                "unit_amount": contribution,
                "tax_behavior": "exclusive",
                "product_data": {
                    "name": CONTRIBUTION_NAME,
                    "tax_code": TAX_CODE_NONTAXABLE,
                },
            },
        })
    return items


def public_origin(handler: SimpleHTTPRequestHandler) -> str:
    host = handler.headers.get("Host", f"127.0.0.1:{PORT}")
    return f"http://{host}"


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, format: str, *args) -> None:
        super().log_message(format, *args)

    def end_headers(self) -> None:
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "same-origin")
        # Make the browser check for edits instead of showing an old copy.
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _blocked(self) -> bool:
        """Keep keys, source files and the full book private.

        This checks the decoded file path, so an encoded address such as
        /%2eenv is caught too.
        """
        try:
            path = Path(self.translate_path(self.path)).relative_to(ROOT)
        except ValueError:
            return True
        return (any(part.startswith(".") for part in path.parts)
                or path.suffix.lower() in PRIVATE_SUFFIXES
                or (ROOT / path).is_dir() and path != Path("."))

    def do_HEAD(self) -> None:
        if self._blocked():
            self.send_error(404, "Not found")
            return
        super().do_HEAD()

    def _json(self, status: int, payload: dict, cookie=None) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if self._blocked():
            self.send_error(404, "Not found")
            return
        parsed = urlparse(self.path)
        if parsed.path in ("/admin", "/admin/"):
            self.path = "/admin.html"
            return super().do_GET()
        if parsed.path == "/api/config":
            try:
                self._json(200, {
                    "publishableKey": require_test_publishable(),
                    "testMode": True,
                    "taxReady": tax_ready(),
                })
            except (RuntimeError, stripe.StripeError):
                self._json(500, {"error": "Checkout is not configured."})
            return
        if parsed.path == "/api/session":
            self._session_status(parse_qs(parsed.query).get("session_id", [""])[0])
            return
        super().do_GET()

    def do_POST(self) -> None:
        if self._blocked():
            self.send_error(404, "Not found")
            return
        path = urlparse(self.path).path
        if path == "/api/stripe/webhook":
            return fulfillment.handle(self, "webhook")
        if path.startswith("/api/admin/"):
            return fulfillment.handle(self, path.split("/")[-1])
        if path == "/api/checkout":
            self._create_checkout()
            return
        self.send_error(404, "Not found")

    def _create_checkout(self) -> None:
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 8192:
                raise ValueError("The order could not be read.")
            books, contribution, note = parse_order(json.loads(self.rfile.read(length)))
        except json.JSONDecodeError:
            self._json(400, {"error": "The order could not be read."})
            return
        except ValueError as exc:
            self._json(400, {"error": str(exc)})
            return

        origin = public_origin(self)
        order = {"store": "arbor", "books": str(books), "contribution_cents": str(contribution)}
        if note:
            order["note"] = note
        try:
            params = {
                "mode": "payment",
                "ui_mode": "form",
                # Cards also cover Apple Pay and Google Pay on a verified live domain.
                "allowed_payment_method_types": ["card"],
                # Link pre-ticks "save my information" and then requires a phone number.
                "wallet_options": {"link": {"display": "never"}},
                "line_items": line_items(books, contribution),
                "return_url": f"{origin}/success.html?session_id={{CHECKOUT_SESSION_ID}}",
                "metadata": order,
                "payment_intent_data": {"metadata": order},
            }
            if books:
                params["shipping_address_collection"] = {"allowed_countries": ["US"]}
            if tax_ready():
                params["automatic_tax"] = {"enabled": True}
            session = stripe.checkout.Session.create(**params)
        except stripe.StripeError as exc:
            self._json(502, {"error": "Stripe could not start checkout.", "detail": str(exc.user_message or exc)})
            return
        except Exception:
            self._json(500, {"error": "Checkout could not start."})
            return
        if not session.client_secret:
            self._json(502, {"error": "Stripe could not start checkout."})
            return
        self._json(200, {"clientSecret": session.client_secret})

    def _session_status(self, session_id: str) -> None:
        if not session_id.startswith("cs_"):
            self._json(400, {"error": "Missing checkout session."})
            return
        try:
            session = stripe.checkout.Session.retrieve(session_id)
        except stripe.StripeError:
            self._json(404, {"error": "Checkout session not found."})
            return
        details = session.to_dict()
        fulfillment.record(details)
        order = details.get("metadata") or {}
        books = int(order.get("books", 0))
        self._json(
            200,
            {
                "test_mode": not session.livemode,
                "books": books,
                "books_cents": books * BOOK_AMOUNT_CENTS,
                "contribution_cents": int(order.get("contribution_cents", 0)),
                "note": order.get("note", ""),
                "tax_cents": session.total_details.amount_tax if session.total_details else 0,
                "status": session.status,
                "payment_status": session.payment_status,
                "amount_total": session.amount_total,
                "currency": session.currency,
            },
        )


def main() -> None:
    load_env()
    stripe.api_key = require_test_secret()
    require_test_publishable()
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"Serving {ROOT} at http://127.0.0.1:{PORT}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
