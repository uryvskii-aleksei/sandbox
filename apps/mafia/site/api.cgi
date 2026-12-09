#!/usr/bin/python3
"""Точка входа Apache. Код и база расположены в приватном каталоге."""

import os
import sys
from pathlib import Path
from wsgiref.handlers import CGIHandler

private = Path(os.environ.get("MAFIA_PRIVATE", Path.home() / "mafia-private"))
sys.path.insert(0, str(private))
from service import TableService

CGIHandler().run(TableService(private / "data" / "rooms.sqlite3"))
