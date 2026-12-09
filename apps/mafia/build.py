"""Собирает отдельно публичные ресурсы и приватную серверную часть."""

from pathlib import Path
from shutil import copy2, rmtree
from tempfile import TemporaryDirectory

root = Path(__file__).resolve().parent
output = root / "dist"
with TemporaryDirectory(dir=root) as tmp:
    stage = Path(tmp)
    public, private = stage / "public", stage / "private"
    public.mkdir()
    private.mkdir()
    for name in ("index.html", "app.js", "style.css", "deck.jpg", "api.cgi", ".htaccess"):
        copy2(root / "site" / name, public / name)
    (public / "api.cgi").chmod(0o700)
    for name in ("game.py", "service.py"):
        copy2(root / name, private / name)
    if output.exists():
        rmtree(output)
    stage.rename(output)
