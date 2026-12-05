#!/usr/bin/python3
"""Точка входа Apache CGI на виртуальном хостинге."""

import sys
from wsgiref.handlers import CGIHandler
from pathlib import Path

private = Path(__file__).resolve().parents[2] / "sift-app"
sys.path.insert(0, str(private))
from catalog import init_db
from service import application_for

db = private / "data" / "sift.sqlite3"
init_db(db)
CGIHandler().run(application_for(db))
