"""Формирует две части поставки из явного списка файлов."""

import shutil
from pathlib import Path
from tempfile import TemporaryDirectory

app = Path(__file__).resolve().parents[1]
out = app / "dist"
with TemporaryDirectory(dir=app) as tmp:
    stage = Path(tmp)
    public = stage / "public"
    private = stage / "private"
    public.mkdir()
    private.mkdir()
    for name in ("index.html", "app.js", "release.js", "mark.svg", "style.css"):
        shutil.copy2(app / "web" / name, public / name)
    for name in (".htaccess", "api.cgi"):
        shutil.copy2(app / "deploy" / name, public / name)
    for name in (
        "sift",
        "service",
        "sbom",
        "release_store",
        "release_views",
        "accounts",
        "inventory",
        "catalog",
        "extra",
        "policy",
        "updates",
        "snippets",
    ):
        shutil.copy2(app / (name + ".py"), private / (name + ".py"))
    shutil.copytree(app / "corpus", private / "corpus")
    shutil.copy2(app / "deploy" / "private.htaccess", private / ".htaccess")
    if out.exists():
        shutil.rmtree(out)
    stage.rename(out)
