"""Single-store fulfillment. Stripe and EasyPost are both restricted to test mode."""
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import threading
import time
from contextlib import closing
from decimal import Decimal
from http.cookies import SimpleCookie
from pathlib import Path

import requests
import stripe

DATA = Path(__file__).parent / ".orders"
lock = threading.RLock()
sessions = {}
attempts = {}


def connect():
    DATA.mkdir(mode=0o700, exist_ok=True)
    db = sqlite3.connect(DATA / "test.sqlite", timeout=15, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("""CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY, sid TEXT UNIQUE, created INTEGER, name TEXT, email TEXT,
      address TEXT, books INTEGER, paid INTEGER, contribution INTEGER, note TEXT,
      status TEXT, shipment TEXT, rate TEXT, service TEXT, postage INTEGER,
      expires INTEGER, tracking TEXT, image BLOB)""")
    db.execute("CREATE TABLE IF NOT EXISTS inventory (id INTEGER PRIMARY KEY, supply INTEGER)")
    return db


def record(s):
    m = s.get("metadata") or {}
    if s.get("livemode") is not False or s.get("payment_status") != "paid" or m.get("store") != "arbor":
        return
    customer = s.get("customer_details") or {}
    dest = (s.get("collected_information") or {}).get("shipping_details") or s.get("shipping_details") or {}
    books = int(m["books"])
    with closing(connect()) as db:
        db.execute("""INSERT INTO orders(sid,created,name,email,address,books,paid,contribution,note,status)
          VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(sid) DO NOTHING""",
          (s["id"], s["created"], dest.get("name") or customer.get("name") or "Customer",
           customer.get("email") or "", json.dumps(dest.get("address") or {}), books,
           s["amount_total"], int(m["contribution_cents"]), m.get("note",""),
           "Ready" if books else "Contribution"))


def login(h, data):
    ip = h.client_address[0]
    now = time.time()
    with lock:
        attempts[ip] = [t for t in attempts.get(ip, []) if t > now - 300]
        if len(attempts[ip]) >= 8:
            return h._json(429, {"error":"Too many attempts. Try again in five minutes."})
        attempts[ip].append(now)
    salt, digest = os.environ["ADMIN_HASH"].split(":")
    actual = hashlib.scrypt(str(data.get("password","")).encode(), salt=bytes.fromhex(salt),
                            n=32768, r=8, p=1, maxmem=67108864).hex()
    if not hmac.compare_digest(actual, digest) or str(data.get("email","")).lower().strip() != os.environ["ADMIN_EMAIL"]:
        return h._json(401, {"error":"Check your email and password."})
    token = secrets.token_urlsafe(32)
    with lock:
        attempts.pop(ip, None)
        for key in list(sessions):
            if sessions[key] < now:
                del sessions[key]
        sessions[token] = now + 28800
    cookie = f"arbor_admin={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800"
    if h.headers.get("Host","").split(":")[0] not in {"localhost","127.0.0.1"}:
        cookie += "; Secure"
    h._json(200, {}, cookie)


def ep(path, payload=None):
    key = os.getenv("EASYPOST_TEST_KEY","")
    if not key.startswith("EZTK"):
        raise ValueError("Add your EasyPost test key and restart the server.")
    resp = requests.request("POST" if payload is not None else "GET",
        "https://api.easypost.com/v2/shipments"+path, auth=(key,""), json=payload, timeout=20)
    if not resp.ok:
        raise ValueError(f"EasyPost returned {resp.status_code}. Check credentials and shipment details.")
    result = resp.json()
    if result.get("mode") != "test":
        raise ValueError("Only EasyPost test shipments are allowed.")
    return result


def quote(db, row):
    sender = json.loads(os.getenv("SHIP_FROM_JSON") or "{}")
    parcel = json.loads(os.getenv("PARCELS_JSON") or "{}").get(str(row["books"]))
    if not sender or not parcel or not all(parcel.get(k) for k in ("weight","length","width","height")):
        raise ValueError(f'Configure the return address and package for {row["books"]} book(s) in .env.')
    a = json.loads(row["address"])
    if a.get("country") != "US" or not a.get("line1") or not a.get("postal_code"):
        raise ValueError("Incomplete US shipping address.")
    dest = dict(name=row["name"], street1=a["line1"], street2=a.get("line2") or "",
                city=a.get("city"), state=a.get("state"), zip=a["postal_code"], country="US")
    options = {"label_format":"PNG","label_size":"4x6"}
    services = {"GroundAdvantage"}
    if os.getenv("MEDIA_MAIL_ELIGIBLE") == "true":
        options["special_rates_eligibility"] = "USPS.MEDIAMAIL"
        services.add("MediaMail")
    job = ep("", {"shipment":{"to_address":dest,"from_address":sender,"parcel":parcel,
                              "options":options,"reference":f'arbor-{row["id"]}'}})
    rates = [r for r in job["rates"] if r["carrier"]=="USPS" and r["currency"]=="USD"
             and r["service"] in services]
    if not rates:
        raise ValueError("No eligible USPS rate returned. Check package and address.")
    r = min(rates, key=lambda v:Decimal(v["rate"]))
    db.execute("UPDATE orders SET shipment=?,rate=?,service=?,postage=?,expires=? WHERE id=?",
        (job["id"],r["id"],r["service"],int(Decimal(r["rate"])*100),time.time()+600,row["id"]))


def label(db, row):
    # Save intent before calling the carrier. An uncertain purchase may only be retrieved.
    path = "/"+row["shipment"]
    if row["status"] == "Ready":
        db.execute("UPDATE orders SET status='Checking' WHERE id=?", (row["id"],))
        job = ep(path+"/buy", {"rate":{"id":row["rate"]}})
    else:
        job = ep(path)
    if not job.get("postage_label"):
        raise ValueError("Purchase unconfirmed. Check EasyPost before retrying.")
    url = job["postage_label"]["label_url"]
    if not url.startswith("https://"):
        raise ValueError("Unexpected label URL.")
    response = requests.get(url, timeout=20)
    response.raise_for_status()
    image = response.content
    if not image.startswith(b"\x89PNG"):
        raise ValueError("Expected a PNG shipping label.")
    db.execute("UPDATE orders SET status='Label ready',tracking=?,image=? WHERE id=?",
               (job["tracking_code"],image,row["id"]))


def letter(rows):
    import pymupdf as pdf
    with pdf.open() as doc:
        for i,row in enumerate(rows):
            if not row["image"]:
                raise ValueError("Select only orders with purchased labels.")
            if i%2 == 0:
                page = doc.new_page(width=612,height=792)
            y = 55 + (i%2)*396
            pic = pdf.Pixmap(row["image"])
            page.insert_image(pdf.Rect(90,y,522,y+288),pixmap=pic,
                              rotate=90 if pic.height > pic.width else 0)
            page.insert_text((90,y-12),f'Order #{row["id"]}   /   Qty {row["books"]}   /   TEST ONLY',fontsize=10)
        return doc.tobytes(deflate=True)


def dashboard(db):
    orders = [dict(r) for r in db.execute("""SELECT id,created,name,email,address,books,paid,
      contribution,note,status,service,postage,tracking FROM orders ORDER BY created DESC,id DESC""")]
    for o in orders:
        o["address"] = json.loads(o["address"])
    missing = [k for k in ("EASYPOST_TEST_KEY","SHIP_FROM_JSON","PARCELS_JSON","STRIPE_WEBHOOK_SECRET")
               if not os.getenv(k)]
    stock = db.execute("SELECT supply FROM inventory WHERE id=1").fetchone()
    return {"orders":orders,"missing":missing,"supply":stock[0] if stock else None}


def action(db, op, data):
    if op=="stock":
        count = data.get("supply")
        if type(count) is not int or not 0 <= count <= 1000000:
            raise ValueError("Enter the total number of sellable copies.")
        db.execute("INSERT OR REPLACE INTO inventory VALUES (1,?)",(count,))
        return {}
    ids = data.get("ids",[])
    if not isinstance(ids,list) or not 1 <= len(ids) <= 50 or any(type(i)!=int for i in ids) or len(set(ids))!=len(ids):
        raise ValueError("Select between 1 and 50 orders.")
    rows = [db.execute("SELECT * FROM orders WHERE id=?", (i,)).fetchone() for i in ids]
    if not all(rows):
        raise ValueError("Refresh the order list.")
    if op == "pdf":
        return letter(rows)
    expected = {"quote":"Ready","buy":"Ready","hand":"Ready","check":"Checking","sent":"Label ready"}
    if op not in expected or any(r["status"]!=expected[op] for r in rows):
        raise ValueError("Selection has changed. Refresh and try again.")
    if op == "buy" and any(not r["expires"] or r["expires"]<time.time()
            or data.get("rates",{}).get(str(r["id"])) != r["rate"] for r in rows):
        raise ValueError("Rates changed or expired. Review postage again.")
    if op in ("hand","sent"):
        db.execute("UPDATE orders SET status=? WHERE id IN ("+",".join("?"*len(ids))+")",
                   ["Hand-delivered" if op=="hand" else "Mailed",*ids])
        return {}
    for row in rows:
        if op=="quote":
            quote(db,row)
        else:
            label(db,row)
    if op=="quote":
        return {"quotes":[dict(db.execute("SELECT id,rate,service,postage FROM orders WHERE id=?",(i,)).fetchone()) for i in ids]}
    return {}


def handle(h, op):
    try:
        if h.command != "POST":
            return h._json(405,{})
        length = int(h.headers.get("Content-Length","0"))
        if not 0 < length <= 1024*1024:
            return h._json(400,{})
        raw = h.rfile.read(length)
        if op=="webhook":
            secret = os.getenv("STRIPE_WEBHOOK_SECRET")
            if not secret:
                return h._json(503,{})
            try:
                event = stripe.Webhook.construct_event(raw,h.headers.get("Stripe-Signature",""),secret)
            except (ValueError,stripe.SignatureVerificationError):
                return h._json(400,{})
            if event.type in ("checkout.session.completed","checkout.session.async_payment_succeeded"):
                record(json.loads(raw)["data"]["object"])
            return h._json(200,{})
        if h.headers.get("X-Arbor-Admin")!="1" or length > 16384:
            return h._json(403,{})
        data = json.loads(raw)
        if op=="login":
            return login(h,data)
        cookie = SimpleCookie(h.headers.get("Cookie","")).get("arbor_admin")
        if not cookie or sessions.get(cookie.value,0)<time.time():
            return h._json(401,{"error":"Please sign in."})
        if op=="logout":
            sessions.pop(cookie.value,None)
            return h._json(200,{},"arbor_admin=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0")
        with closing(connect()) as db:
            if op=="orders":
                return h._json(200,dashboard(db))
            with lock:
                result = action(db,op,data)
        if op=="pdf":
            h.send_response(200)
            h.send_header("Content-Type","application/pdf")
            h.send_header("Content-Disposition",'attachment; filename="shipping-labels.pdf"')
            h.send_header("Cache-Control","private, no-store")
            h.send_header("Content-Length",str(len(result)))
            h.end_headers()
            h.wfile.write(result)
        else:
            h._json(200,result)
    except requests.RequestException:
        h._json(502,{"error":"Carrier connection failed. Refresh and check pending purchases."})
    except ValueError as exc:
        h._json(400,{"error":str(exc)})
    except Exception:
        h._json(500,{"error":"Could not complete the request. Check settings and refresh orders."})
