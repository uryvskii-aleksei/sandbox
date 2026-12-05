"""Реестры лицензий, бюллетени OSV и локальный индекс CVE ↔ БДУ."""

import json
import os
from contextlib import closing
import re
import sqlite3
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from http.client import HTTPException
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET

from inventory import xml
from release_store import SCHEMA, migrate, record_changes
from sbom import normalized


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect(path):
    db = sqlite3.connect(path, timeout=20)
    db.row_factory = sqlite3.Row
    return db


def init_db(path):
    Path(path).parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with closing(connect(path)) as db, db:
        db.executescript(
            """
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS reports(
                id TEXT PRIMARY KEY, summary TEXT NOT NULL, body TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS cache(
                source TEXT, ecosystem TEXT, name TEXT, version TEXT, date TEXT, body TEXT,
                PRIMARY KEY (source, ecosystem, name, version));
            CREATE TABLE IF NOT EXISTS owners(id TEXT PRIMARY KEY, owner TEXT NOT NULL);
            CREATE INDEX IF NOT EXISTS owners_by_owner ON owners(owner);
            CREATE TABLE IF NOT EXISTS report_parts(id TEXT, eco TEXT, name TEXT, version TEXT,
                PRIMARY KEY(id,eco,name,version));
            CREATE TABLE IF NOT EXISTS watch(eco TEXT, name TEXT, version TEXT, due INTEGER DEFAULT 0,
                PRIMARY KEY(eco,name,version));
            CREATE TABLE IF NOT EXISTS maintenance(key TEXT PRIMARY KEY, value TEXT);
            CREATE TABLE IF NOT EXISTS accounts(
                id TEXT PRIMARY KEY, email TEXT NOT NULL, email_key TEXT NOT NULL UNIQUE,
                salt BLOB NOT NULL, rounds INTEGER NOT NULL, verifier BLOB NOT NULL);
            CREATE TABLE IF NOT EXISTS sessions(
                token TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id), expires INTEGER NOT NULL);
            CREATE INDEX IF NOT EXISTS sessions_by_expiry ON sessions(expires);
            CREATE TABLE IF NOT EXISTS login_attempts(
                peer TEXT, slot INTEGER, count INTEGER, PRIMARY KEY(peer,slot));
            CREATE TABLE IF NOT EXISTS bdu(
                cve TEXT, id TEXT, title TEXT, PRIMARY KEY(cve, id));
        """
            + SCHEMA
        )
        migrate(db)


def import_bdu(path, source):
    with closing(connect(path)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        # Сравниваем лишь связи бюллетеней, для которых уже известны координаты пакетов.
        bindings = """SELECT DISTINCT k.source,k.eco,k.name,k.version,b.id AS issue
            FROM issue_keys k JOIN bdu b ON b.cve=k.alias"""
        db.execute("CREATE TEMP TABLE previous_bindings AS " + bindings)
        db.execute("DELETE FROM bdu")
        for _, node in ET.iterparse(source, events=("end",)):
            if node.tag.split("}")[-1] != "vul":
                continue
            ident = (node.findtext("identifier") or "").strip()
            if re.fullmatch(r"BDU:\d{4}-\d+", ident):
                for alias in node.findall("identifiers/identifier"):
                    cve = (alias.text or "").strip()
                    if re.fullmatch(r"CVE-\d{4}-\d+", cve):
                        db.execute(
                            "INSERT OR REPLACE INTO bdu VALUES (?,?,?)",
                            (cve, ident, (node.findtext("name") or "")[:1000]),
                        )
            node.clear()
        count = db.execute("SELECT count(*) FROM bdu").fetchone()[0]
        if not count:
            raise ValueError("В выгрузке отсутствуют пары БДУ и CVE.")
        db.execute("CREATE TEMP TABLE current_bindings AS " + bindings)
        for left, right, kind in [
            ("current_bindings", "previous_bindings", "bdu-linked"),
            ("previous_bindings", "current_bindings", "bdu-unlinked"),
        ]:
            db.execute(
                f"""INSERT INTO risk_changes(source,eco,name,version,issue,change,observed)
                SELECT source,eco,name,version,issue,?,? FROM (
                SELECT * FROM {left} EXCEPT SELECT * FROM {right})""",
                (kind, now()),
            )
    return count


def fetch(url, *, payload=None, accept="application/json"):
    data = json.dumps(payload).encode() if payload is not None else None
    req = Request(
        url,
        data=data,
        headers={
            "Accept": accept,
            "Content-Type": "application/json",
            "User-Agent": "Sift-SCA/1",
        },
    )
    with urlopen(req, timeout=7) as res:
        raw = res.read(12 * 1024 * 1024 + 1)
        if len(raw) > 12 * 1024 * 1024:
            raise ValueError("Ответ реестра слишком велик")
        return (
            json.loads(raw) if accept == "application/json" else raw.decode("utf-8-sig")
        )


def get_license(c, request):
    name, version = quote(c["name"], safe=""), quote(c["version"], safe="")
    if c["ecosystem"] == "npm":
        base = os.getenv("SIFT_NPM_URL", "https://registry.npmjs.org").rstrip("/")
        url = f"{base}/{name}/{version}"
        doc = request(url)
        value = doc.get("license")
        if isinstance(value, dict):
            value = value.get("type")
    elif c["ecosystem"] == "PyPI":
        base = os.getenv("SIFT_PYPI_URL", "https://pypi.org/pypi").rstrip("/")
        url = f"{base}/{name}/{version}/json"
        info = request(url)["info"]
        value = info.get("license_expression")
    elif c["ecosystem"] != "NuGet":
        return {"license": None, "source": None}
    else:
        base = os.getenv(
            "SIFT_NUGET_URL", "https://api.nuget.org/v3-flatcontainer"
        ).rstrip("/")
        name = name.lower()
        url = f"{base}/{name}/{version.lower()}/{name}.nuspec"
        doc = xml(request(url, accept="application/xml"))
        node = doc.find("./metadata/license")
        value = (
            node.text if node is not None and node.get("type") == "expression" else None
        )
    return {"license": value[:300] if isinstance(value, str) else None, "source": url}


def published_fixes(component, record, request, published):
    """Проверяем границы стабильных npm SEMVER-интервалов и публикацию в реестре."""
    if component["ecosystem"] != "npm":
        return []

    def numeric(value):
        if isinstance(value, str) and re.fullmatch(
            r"(?:0|[1-9][0-9]{0,8})(?:\.(?:0|[1-9][0-9]{0,8})){2}", value
        ):
            return tuple(map(int, value.split(".")))
        return None

    installed = numeric(component["version"])
    if installed is None:
        return []
    intervals, candidates, explicitly_affected = [], set(), set()
    for entry in record.get("affected", []):
        pkg = entry.get("package", {})
        if pkg.get("ecosystem") != "npm" or pkg.get("name") != component["name"]:
            continue
        explicitly_affected.update(entry.get("versions", []))
        for r in entry.get("ranges", []):
            if r.get("type") != "SEMVER":
                return []
            start = None
            for event in r.get("events", []):
                if "introduced" in event:
                    start = (
                        (0, 0, 0)
                        if event["introduced"] == "0"
                        else numeric(event["introduced"])
                    )
                    if start is None:
                        return []
                elif "fixed" in event and start is not None:
                    end = numeric(event["fixed"])
                    if end is None or end <= start:
                        return []
                    intervals.append((start, end))
                    if start <= installed < end:
                        candidates.add(event["fixed"])
                    start = None
                else:
                    return []
            if start is not None:
                intervals.append((start, None))
    fixes = []
    for candidate in sorted(candidates, key=numeric):
        version = numeric(candidate)
        if candidate in explicitly_affected or any(
            lo <= version and (hi is None or version < hi) for lo, hi in intervals
        ):
            continue
        if candidate not in published:
            if len(published) >= 8:
                continue
            base = os.getenv("SIFT_NPM_URL", "https://registry.npmjs.org").rstrip("/")
            url = f"{base}/{quote(component['name'], safe='')}/{candidate}"
            try:
                entry = request(url)
                published[candidate] = (
                    entry.get("name") == component["name"]
                    and entry.get("version") == candidate
                )
            except (OSError, HTTPException, ValueError, AttributeError):
                published[candidate] = False
        if published[candidate]:
            fixes.append(
                {
                    "version": candidate,
                    "branch": "same-major" if installed[0] == version[0] else "major",
                }
            )
    return fixes


def get_advisories(c, request):
    base = os.getenv("SIFT_OSV_URL", "https://api.osv.dev").rstrip("/")
    query = {
        "package": {"ecosystem": c["ecosystem"], "name": c["name"]},
        "version": c["version"],
    }
    advisories = {}
    tokens = set()
    withdrawn = set()
    published = {}
    while True:
        page = request(f"{base}/v1/query", payload=query)
        if not isinstance(page, dict) or not isinstance(page.get("vulns", []), list):
            raise ValueError("Некорректный ответ OSV")
        for record in page.get("vulns", []):
            if record.get("withdrawn"):
                withdrawn.add(record["id"])
                continue
            ident = record["id"]
            if not isinstance(ident, str) or not ident:
                raise ValueError("Нет идентификатора OSV")
            severity = record.get("database_specific", {}).get("severity") or ""
            advisories[ident] = dict(
                id=ident,
                aliases=record.get("aliases") or [],
                summary=(record.get("summary") or "")[:1000],
                severity=str(severity).upper(),
                fixes=published_fixes(c, record, request, published),
            )
        token = page.get("next_page_token")
        if not token:
            return list(advisories.values()), withdrawn
        if token in tokens or len(tokens) >= 100:
            raise ValueError("Не удалось получить все страницы OSV")
        tokens.add(token)
        query["page_token"] = token


def enrich(report, path, online, request=fetch):
    components = report["components"]
    errors = (
        OSError,
        HTTPException,
        ValueError,
        ET.ParseError,
        KeyError,
        TypeError,
        AttributeError,
    )
    # Ключ учитывает адрес источника при переключении на зеркало.
    osv_source = "osv:" + os.getenv("SIFT_OSV_URL", "https://api.osv.dev")

    def catalog_key(c):
        key = {
            "npm": "SIFT_NPM_URL",
            "NuGet": "SIFT_NUGET_URL",
            "PyPI": "SIFT_PYPI_URL",
        }.get(c["ecosystem"], "SIFT_REGISTRY")
        return "license:" + os.getenv(key, "public")

    def cached(db, key, c):
        row = db.execute(
            "SELECT date,body FROM cache WHERE source=? AND ecosystem=? AND name=? AND version=?",
            (
                key,
                c["ecosystem"],
                normalized(c["ecosystem"], c["name"]),
                c["version"],
            ),
        ).fetchone()
        return (row["date"], json.loads(row["body"])) if row else (None, None)

    def retrieve(c):
        results = []
        sources = [(osv_source, get_advisories)]
        if not c["licenses"]:
            sources.append((catalog_key(c), get_license))
        for key, fn in sources:
            try:
                value = fn(c, request)
            except HTTPError as exc:
                if fn == get_license and exc.code == 404:
                    continue
                value = None
            except errors:
                value = None
            results.append((key, value))
        return results

    started = time.time_ns()
    exact = [c for c in components if c["exact"]]
    with closing(connect(path)) as db, db, ThreadPoolExecutor(max_workers=10) as pool:
        network = pool.map(retrieve, exact) if online else ([] for _ in exact)
        for c, values in zip(exact, network):
            for key, value in values:
                if value is not None:
                    if key == osv_source:
                        if not db.in_transaction:
                            db.execute("BEGIN IMMEDIATE")
                        _, previous = cached(db, key, c)
                        value, withdrawn = value
                        coord = (
                            key,
                            c["ecosystem"],
                            normalized(c["ecosystem"], c["name"]),
                            c["version"],
                        )
                        newer = db.execute(
                            "SELECT started FROM osv_requests WHERE source=? AND eco=? AND name=? AND version=?",
                            coord,
                        ).fetchone()
                        if newer and newer[0] > started:
                            continue
                        db.execute(
                            "INSERT OR REPLACE INTO osv_requests VALUES(?,?,?,?,?)",
                            (*coord, started),
                        )
                        record_changes(
                            db, coord, previous or [], value, withdrawn, now()
                        )
                    db.execute(
                        "INSERT OR REPLACE INTO cache VALUES(?,?,?,?,?,?)",
                        (
                            key,
                            c["ecosystem"],
                            normalized(c["ecosystem"], c["name"]),
                            c["version"],
                            now(),
                            json.dumps(value, ensure_ascii=False),
                        ),
                    )
                elif key != osv_source:
                    report["warnings"].append(
                        f'{c["name"]}@{c["version"]} — реестр лицензий недоступен'
                    )
            db.commit()
            date, advisories = cached(db, osv_source, c)
            fresh = any(
                key == osv_source and value is not None for key, value in values
            )
            if date:
                c.update(
                    advisories=advisories,
                    checkedAt=date,
                    status="checked" if fresh else "cached",
                )
            elif online:
                c["status"] = "error"
            if online and not fresh:
                report["warnings"].append(
                    f'{c["name"]}@{c["version"]} — OSV недоступен'
                )
            if not c["licenses"]:
                _, data = cached(db, catalog_key(c), c)
                if data and data["license"]:
                    c["licenses"].append(data["license"])
                    c["licenseSource"] = data["source"]
            for a in c["advisories"]:
                bdu = {}
                for alias in [a["id"], *a["aliases"]]:
                    for row in db.execute(
                        "SELECT id,title FROM bdu WHERE cve=?", (alias,)
                    ):
                        bdu[row["id"]] = row["title"]
                a["bdu"] = bdu
