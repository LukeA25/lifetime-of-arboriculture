"""Build the public site. Run from the repository root."""
from pathlib import Path
import os
import re
import shutil

OUTPUT = Path("dist")
FILES = """
css/site.css css/checkout.css css/reader.css css/admin.css
js/branch.js js/checkout.js js/reader.js js/leaves.js js/admin.js
fonts/fonts.css
fonts/OFL-Montserrat.txt fonts/OFL-Outfit.txt fonts/OFL-CormorantGaramond.txt
assets/award-tight.jpg assets/bg-lookup.jpg assets/bg-shafts.jpg assets/bg-path.jpg
assets/cover-redtree.png assets/favicon.png assets/portrait-thumb.jpg
assets/portrait.jpg assets/talk.png assets/torn-edge.svg assets/autumn-wide.webp
checkout.html success.html admin.html
""".split()
FILES += [f"assets/leaves/leaf-{i}.webp" for i in range(1, 8)]
FILES += [f"assets/preview/page-{i:02d}.webp" for i in range(1, 11)]
FILES += ["assets/preview/small-04.webp", "assets/preview/small-08.webp"]
FILES += [f"fonts/files/{name}.ttf" for name in
          ("mont-1", "mont-2", "mont-3", "mont-4", "new-4", "new-5", "new-6")]


def closed(html: str, name: str) -> str:
    html = re.sub(r'<a class="btn btn-ghost" href="checkout.html\?books=0">Make a Contribution</a>', '', html)
    html = re.sub(r'<a class="btn" href="checkout\.html">.*?</a>',
                  '<a class="btn" href="index.html#order">Availability</a>', html)
    html = html.replace('<span>Order</span>', '<span>Availability</span>')
    html = html.replace('<h2>Order a Copy</h2>', '<h2>Book availability</h2>')
    html = html.replace('The paperback is $50, and you can order more than one.</p>\n          <a class="btn" href="index.html#order">Availability</a>',
                        'The paperback will be $50 USD including US shipping. Orders and contributions are not open yet.</p>')
    html = html.replace('Contribute to David’s care', 'How the book supports David')
    if 'checkout.html' in html or (name == 'index.html' and 'not open yet' not in html):
        raise ValueError(f"Review pre-sales copy in {name}")
    return html


def build():
    if OUTPUT.exists():
        shutil.rmtree(OUTPUT)
    OUTPUT.mkdir()
    for name in FILES:
        source = Path(name)
        if source.resolve() != Path.cwd() / name:
            raise ValueError(f"Unexpected symlink: {name}")
        target = OUTPUT / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
    checkout_open = os.environ.get("CHECKOUT_ENABLED") == "true"
    for name in ("index.html", "about.html"):
        html = Path(name).read_text()
        if not checkout_open:
            html = closed(html, name)
        (OUTPUT / name).write_text(html)
    (OUTPUT / "404.html").write_text(
        '<!doctype html><html lang="en"><title>Page unavailable</title>'
        '<h1>Page unavailable</h1><a href="/">Return to the book</a></html>')
    (OUTPUT / "_headers").write_text(
        "/*\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n"
        "  Referrer-Policy: strict-origin-when-cross-origin\n")


if __name__ == "__main__":
    build()
