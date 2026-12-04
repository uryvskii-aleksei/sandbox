"""Периодическая перепроверка координат и потоковая загрузка БДУ."""

import tempfile
import time
import zipfile
from contextlib import closing
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from catalog import connect, enrich, fetch, import_bdu, now

BDU_URL = "https://bdu.fstec.ru/files/documents/vulxml.zip"


def refresh(path, request=fetch, limit=30):
    stamp = int(time.time())
    with closing(connect(path)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        rows = db.execute(
            "SELECT eco,name,version FROM watch WHERE due<=? ORDER BY due LIMIT ?",
            (stamp, limit),
        ).fetchall()
        db.executemany(
            "UPDATE watch SET due=? WHERE eco=? AND name=? AND version=?",
            ((stamp + 900, *row) for row in rows),
        )
    items = [
        dict(
            ecosystem=r[0],
            name=r[1],
            version=r[2],
            exact=True,
            status="offline",
            licenses=[],
            advisories=[],
        )
        for r in rows
    ]
    note = {"components": items, "warnings": []}
    enrich(note, path, True, request)
    with closing(connect(path)) as db, db:
        for c in items:
            delay = 86400 if c["status"] == "checked" else 900
            db.execute(
                "UPDATE watch SET due=? WHERE eco=? AND name=? AND version=?",
                (stamp + delay, c["ecosystem"], c["name"], c["version"]),
            )
        if any(c["status"] == "checked" for c in items):
            db.execute(
                "INSERT OR REPLACE INTO maintenance VALUES('osv_updated',?)", (now(),)
            )
    return {
        "attempted": len(items),
        "checked": sum(c["status"] == "checked" for c in items),
    }


def sync_bdu(path):
    headers = {}
    with closing(connect(path)) as db:
        row = db.execute(
            "SELECT value FROM maintenance WHERE key='bdu_etag'"
        ).fetchone()
        if row:
            headers["If-None-Match"] = row[0]
    try:
        response = urlopen(Request(BDU_URL, headers=headers), timeout=30)
    except HTTPError as err:
        if err.code == 304:
            return "БДУ актуальна"
        raise
    with response, tempfile.TemporaryFile() as archive:
        total = 0
        while chunk := response.read(1024 * 1024):
            total += len(chunk)
            if total > 160 * 1024 * 1024:
                raise ValueError("Превышен лимит архива БДУ.")
            archive.write(chunk)
        with zipfile.ZipFile(archive) as data:
            candidates = [
                m
                for m in data.infolist()
                if Path(m.filename).name.lower() == "vulxml.xml"
            ]
            if len(candidates) != 1 or candidates[0].file_size > 2 * 1024**3:
                raise ValueError("Неизвестный формат выгрузки БДУ.")
            with data.open(candidates[0]) as xml:
                count = import_bdu(path, xml)
        with closing(connect(path)) as db, db:
            db.executemany(
                "INSERT OR REPLACE INTO maintenance VALUES(?,?)",
                [
                    ("bdu_etag", response.headers.get("ETag", "")),
                    ("bdu_updated", now()),
                ],
            )
    return f"Обновлено связей CVE и БДУ: {count}"


def tick(path, job):
    # Атомарное резервирование интервала ограничивает параллельные HTTP-запуски.
    key = "next_" + job
    stamp = int(time.time())
    with closing(connect(path)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT value FROM maintenance WHERE key=?", (key,)).fetchone()
        if row and int(row[0]) > stamp:
            return {"state": "scheduled"}
        db.execute(
            "INSERT OR REPLACE INTO maintenance VALUES(?,?)",
            (key, str(stamp + (86400 if job == "bdu" else 120))),
        )
    try:
        if job == "bdu":
            result = sync_bdu(path)
            with closing(connect(path)) as db, db:
                db.execute(
                    "INSERT OR REPLACE INTO maintenance VALUES('bdu_checked',?)",
                    (now(),),
                )
            return {"result": result}
        return refresh(path)
    except Exception:
        with closing(connect(path)) as db, db:
            db.execute(
                "UPDATE maintenance SET value=? WHERE key=?", (str(stamp + 900), key)
            )
        raise
