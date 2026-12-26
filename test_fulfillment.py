import io
import json
import hashlib
import hmac
import os
import time
import unittest
import tempfile
from pathlib import Path
from unittest.mock import Mock, patch

import pymupdf
import server
import fulfillment as f


class Request:
    def __init__(self, raw):
        self.raw = io.BytesIO(raw)
        self.out = bytearray()

    def makefile(self, *args):
        return self.raw

    def sendall(self, data):
        self.out.extend(data)


class AdminTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.enterContext(patch.object(f,"DATA",Path(tmp.name)))
        digest = hashlib.scrypt(b"pass",salt=b"salt",n=32768,r=8,p=1,maxmem=67108864).hex()
        self.enterContext(patch.dict(os.environ,ADMIN_HASH="73616c74:"+digest,ADMIN_EMAIL="admin@example.com",
            STRIPE_WEBHOOK_SECRET="whsec_local",SHIP_FROM_JSON='{"country":"US"}',
            PARCELS_JSON='{"1":{"weight":15,"height":1,"length":12,"width":9}}',MEDIA_MAIL_ELIGIBLE="true"))
        self.cookie = ""
        f.attempts.clear()

    def request(self, op, body=None, status=200):
        raw = json.dumps(body or {}).encode()
        path = "/api/admin/"+op
        headers = "X-Arbor-Admin: 1\r\n"
        if op=="webhook":
            path="/api/stripe/webhook"
            t=str(int(time.time()))
            sig=hmac.new(b"whsec_local",t.encode()+b"."+raw,hashlib.sha256).hexdigest()
            headers=f"Stripe-Signature: t={t},v1={sig}\r\n"
        req=Request((f"POST {path} HTTP/1.0\r\nHost: localhost\r\nCookie: {self.cookie}\r\n"+
                     headers+f"Content-Length: {len(raw)}\r\n\r\n").encode()+raw)
        server.Handler(req,("127.0.0.1",1234),None)
        header, payload=bytes(req.out).split(b"\r\n\r\n",1)
        self.assertEqual(int(header.split()[1]),status,payload[:120])
        if op=="pdf" and status==200:
            self.assertIn(b'Content-Disposition: attachment; filename="shipping-labels.pdf"',header)
        if b"Set-Cookie:" in header:
            self.cookie=header.split(b"Set-Cookie: ")[1].split(b";")[0].decode()
        return payload if op=="pdf" and status==200 else json.loads(payload)

    def test_workflow(self):
        self.request("orders",status=401)
        self.request("login",{"email":"admin@example.com","password":"bad"},401)
        self.request("login",{"email":"admin@example.com","password":"pass"})
        self.request("stock",{"supply":50})
        for i in [1,1,2,3,4,5]:
            obj=dict(id=f"cs_test_{i}",created=1,livemode=False,payment_status="paid",
                metadata=dict(store="arbor",books=int(i!=5),contribution_cents=100),amount_total=5100,
                collected_information={"shipping_details":{"name":"Test","address":
                    {"country":"US","line1":"Main","postal_code":"02108"}}})
            self.request("webhook",dict(id="evt_test",object="event",type="checkout.session.completed",data={"object":obj}))
        data=self.request("orders")
        self.assertEqual(len(data["orders"]),5)
        self.assertEqual(data["supply"],50)
        self.request("hand",{"ids":[5]},400)
        self.request("hand",{"ids":[4]})
        self.request("quote",{"ids":[4]},400)
        ids=[1,2,3]
        price={"id":"shp_a","rates":[dict(currency="USD",carrier="USPS",service="MediaMail",rate="4.39",id="r")]}
        with patch.object(f,"ep",return_value=price):
            self.assertEqual(self.request("quote",{"ids":ids})["quotes"][0]["postage"],439)
        buy={"ids":ids,"rates":{str(i):"r" for i in ids}}
        self.request("buy",{"ids":ids},400)
        with pymupdf.open() as doc:
            page=doc.new_page(width=288,height=432)
            page.draw_rect((1,1,287,431))
            page.insert_text((20,50),"SIMULATED LABEL",fontsize=18)
            png=page.get_pixmap().tobytes()
        with patch.object(f,"ep",return_value=dict(postage_label={"label_url":"https://example.com/test"},tracking_code="test")) as ep, patch.object(f.requests,"get",return_value=Mock(content=png)):
            self.request("buy",buy)
            self.request("buy",buy,400)
            self.assertEqual(ep.call_count,3)
            self.request("sent",{"ids":ids})
            for _ in range(2):
                result=self.request("pdf",{"ids":ids})
                with pymupdf.open(stream=result,filetype="pdf") as doc:
                    self.assertEqual(len(doc),2)
                    self.assertEqual(doc[0].rect,pymupdf.Rect(0,0,612,792))
                    self.assertEqual(len(doc[0].get_image_info()),2)
                    if os.getenv("RENDER_TEST"):
                        doc[0].get_pixmap().save(os.environ["RENDER_TEST"])
            self.assertEqual(ep.call_count,3)
        self.request("logout")
        self.request("orders",status=401)
