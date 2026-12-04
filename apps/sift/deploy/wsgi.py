"""Точка входа Apache mod_wsgi на виртуальном хостинге."""

import sys
from pathlib import Path

private = Path(__file__).resolve().parents[2] / "sift-app"
sys.path.insert(0, str(private))
from catalog import init_db
from service import application_for

db = private / "data" / "sift.sqlite3"
init_db(db)
application = application_for(db)
