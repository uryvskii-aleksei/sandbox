#!/usr/bin/python3
"""Точка входа Apache. Код и база расположены в приватном каталоге."""

import os
import sys
from pathlib import Path
from wsgiref.handlers import CGIHandler

private = Path(os.environ.get("MAFIA_PRIVATE", Path.home() / "mafia-private"))
sys.path.insert(0, str(private))
from service import Mailer, TableService

mailer = Mailer(os.environ["MAFIA_PUBLIC_URL"], sender=os.environ.get("MAFIA_MAIL_FROM"))
CGIHandler().run(TableService(private / "data" / "rooms.sqlite3", mailer))
