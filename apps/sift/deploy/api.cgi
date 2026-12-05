#!/usr/bin/python3
"""Точка входа Apache CGI на виртуальном хостинге."""

import sys
from wsgiref.handlers import CGIHandler
from pathlib import Path

sys.dont_write_bytecode = True
private = Path(__file__).resolve().parents[1] / ".sift-private"
sys.path.insert(0, str(private))
from catalog import init_db
from service import application_for

db = private / "data" / "sift.sqlite3"
init_db(db)
CGIHandler().run(application_for(db))
