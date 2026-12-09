"""Собирает отдельно публичные ресурсы и приватную серверную часть."""

import argparse
import hashlib
import json
from pathlib import Path
from shutil import copy2, rmtree
from tempfile import TemporaryDirectory

parser = argparse.ArgumentParser()
parser.add_argument("--timeweb", action="store_true")
args = parser.parse_args()
root = Path(__file__).resolve().parent
output = root / "dist"
with TemporaryDirectory(dir=root) as tmp:
    stage = Path(tmp)
    public, private = stage / "public", stage / "private"
    public.mkdir()
    private.mkdir()
    for name in ("index.html", "app.js", "style.css", "deck.jpg", "api.cgi", ".htaccess"):
        copy2(root / "site" / name, public / name)
    index = public / "index.html"
    html = index.read_text()
    for asset in ("app.js", "style.css"):
        version = hashlib.sha256((public / asset).read_bytes()).hexdigest()[:16]
        html = html.replace(f'"/mafia/{asset}"', f'"/mafia/{asset}?v={version}"')
    index.write_text(html)
    if args.timeweb:
        (private / ".htaccess").write_text("Require all denied\n")
        target = json.loads((root / "deploy" / "timeweb.json").read_text())
        with (public / ".htaccess").open("a") as config:
            config.write(f'SetEnv MAFIA_PRIVATE "{target["privatePath"]}"\n')
    (public / "api.cgi").chmod(0o700)
    for name in ("game.py", "service.py"):
        copy2(root / name, private / name)
    if output.exists():
        rmtree(output)
    stage.rename(output)
