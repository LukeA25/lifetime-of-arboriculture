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
        page.goto(f"http://127.0.0.1:{server.server_port}/")
        expect(page.locator("h1")).to_have_text("A Lifetime of Arboriculture")
        page.locator("#topic-pruning").click()
        expect(page.locator("#topic-pruning")).to_have_attribute("aria-expanded", "true")
        page.get_by_text("Read About David", exact=True).click()
        expect(page.locator("h1")).to_be_visible()
        expect(page).to_have_url(page.url.split("/about.html")[0] + "/about.html")
        page.locator("a.btn").last.click()
        expect(page.locator("#order")).to_contain_text("not open yet")
        assert not errors, errors
        page.close()
    browser.close()
    server.shutdown()
