"""Build a static shell per app inside the existing read-only public asset mount."""
from status_snapshot import ROOT, PRODUCTS, OUTPUT, save


def build():
    template = (ROOT / "web/index.html").read_text()
    for slug, service in PRODUCTS.items():
        shell = (template.replace("__SLUG__", slug).replace("__NAME__", service["name"])
                 .replace("__LOGO__", service["logo"]))
        save(OUTPUT / slug / "index.html", shell.encode())
    for name in ("status.css", "status.js"):
        save(OUTPUT / name, (ROOT / "web" / name).read_bytes())


if __name__ == "__main__":
    build()
