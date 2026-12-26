"""Check HTML, local links, style assets and inline scripts."""
from html.parser import HTMLParser
from pathlib import Path
import re
import subprocess
from urllib.parse import urlsplit


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = set()
        self.links = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if "id" in attrs:
            assert attrs["id"] not in self.ids, (path, attrs["id"])
            self.ids.add(attrs["id"])
        for key in ("href", "src"):
            if key in attrs:
                assert attrs[key] and attrs[key] != "#", path
                self.links.append(attrs[key])
        if "aria-controls" in attrs:
            self.links.append("#" + attrs["aria-controls"])


for root in (Path("."), Path("dist")):
    pages = {}
    for path in root.glob("*.html"):
        page = Page()
        text = path.read_text()
        page.feed(text)
        pages[path.resolve()] = page
        for script in re.findall(r"<script[^>]*>(.*?)</script>", text, re.S):
            if script.strip():
                subprocess.run(["node", "--check"], input=script, text=True, check=True)
    assert pages, root
    for path in [*pages, *root.glob("css/*.css"), root / "fonts/fonts.css"]:
        links = pages[path].links.copy() if path in pages else []
        links += re.findall(r"""url\(['"]?([^'")]+)""", path.read_text())
        for link in links:
            parsed = urlsplit(link)
            if parsed.scheme or parsed.netloc:
                continue
            target = ((root if parsed.path.startswith("/") else path.parent)
                      / parsed.path.lstrip("/")).resolve() if parsed.path else path.resolve()
            if target.is_dir():
                target /= "index.html"
            assert target.is_relative_to(root.resolve()) and target.is_file(), (path, link)
            if parsed.fragment and target in pages:
                assert parsed.fragment in pages[target].ids, (path, link)
print("Source and public site checks passed.")
