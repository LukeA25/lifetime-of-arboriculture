"""Exercise the published pages in desktop and mobile Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

from playwright.sync_api import expect, sync_playwright

handler = partial(SimpleHTTPRequestHandler, directory="dist")
with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch()
    for width in (390, 1440):
        page = browser.new_page(viewport={"width": width, "height": 900},
                                reduced_motion="reduce")
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        origin = f"http://127.0.0.1:{server.server_port}"
        page.goto(origin + "/")
        expect(page.locator("h1")).to_have_text("A Lifetime of Arboriculture")
        page.locator("#topic-pruning").click()
        expect(page.locator("#topic-pruning")).to_have_attribute("aria-expanded", "true")
        page.get_by_text("Read About David", exact=True).click()
        expect(page).to_have_url(origin + "/about.html")
        expect(page.locator("h1")).to_have_text("Celebrating David’s Legacy")
        expect(page.locator('a[href*="checkout"]')).to_have_count(0)
        page.get_by_role("link", name="Availability", exact=True).last.click()
        expect(page).to_have_url(origin + "/index.html#order")
        expect(page.locator('a[href*="checkout"]')).to_have_count(0)
        expect(page.locator("#order")).to_contain_text("not open yet")
        assert not errors, errors
        page.close()
    browser.close()
    server.shutdown()
