"""Собирает отдельно публичные ресурсы и приватную серверную часть."""

import argparse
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
    if args.timeweb:
        (private / ".htaccess").write_text("Require all denied\n")
        target = json.loads((root / "deploy" / "timeweb.json").read_text())
        with (public / ".htaccess").open("a") as config:
            for env, field in (("MAFIA_PRIVATE", "privatePath"), ("MAFIA_PUBLIC_URL", "url"),
                               ("MAFIA_MAIL_FROM", "mailFrom")):
                config.write(f'SetEnv {env} "{target[field]}"\n')
    (public / "api.cgi").chmod(0o700)
    for name in ("game.py", "service.py"):
        copy2(root / name, private / name)
    if output.exists():
        rmtree(output)
    stage.rename(output)
