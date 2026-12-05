"""Индексы истории релизов и изменений в публичных реестрах."""

import json
from datetime import date

from sbom import normalized

SCHEMA = """
CREATE TABLE IF NOT EXISTS scan_meta(
 id TEXT PRIMARY KEY, product TEXT, release TEXT, repo TEXT, revision TEXT,
 floor INTEGER, import_key TEXT);
CREATE INDEX IF NOT EXISTS meta_release ON scan_meta(product,release,repo);
CREATE INDEX IF NOT EXISTS meta_import ON scan_meta(import_key);
CREATE TABLE IF NOT EXISTS locations(
 report TEXT, eco TEXT, name TEXT, version TEXT, exact INTEGER, paths TEXT,
 PRIMARY KEY(report,eco,name,version,exact));
CREATE INDEX IF NOT EXISTS location_name ON locations(name COLLATE NOCASE,version);
CREATE INDEX IF NOT EXISTS location_coordinate ON locations(eco,name,version,exact);
CREATE TABLE IF NOT EXISTS osv_requests(source TEXT,eco TEXT,name TEXT,version TEXT,started INTEGER,PRIMARY KEY(source,eco,name,version));
CREATE TABLE IF NOT EXISTS issue_keys(
 source TEXT, eco TEXT, name TEXT, version TEXT, issue TEXT, alias TEXT COLLATE NOCASE,
 PRIMARY KEY(source,eco,name,version,issue,alias));
CREATE INDEX IF NOT EXISTS issue_alias ON issue_keys(source,alias);
CREATE INDEX IF NOT EXISTS bdu_identifier ON bdu(id,cve);
CREATE TABLE IF NOT EXISTS risk_changes(
 seq INTEGER PRIMARY KEY, source TEXT, eco TEXT, name TEXT, version TEXT, issue TEXT,
 change TEXT, before TEXT, after TEXT, observed TEXT);
CREATE INDEX IF NOT EXISTS changes_coordinate ON risk_changes(source,eco,name,version,seq);
CREATE TABLE IF NOT EXISTS decisions(
 seq INTEGER PRIMARY KEY, report TEXT, eco TEXT, name TEXT, version TEXT, issue TEXT,
 state TEXT, reason TEXT, due TEXT, recorded TEXT);
CREATE INDEX IF NOT EXISTS decision_component ON decisions(report,eco,name,version,issue,seq);
"""


def index_components(db, report):
    values = {}
    for c in report["components"]:
        key = (
            c["ecosystem"],
            normalized(c["ecosystem"], c["name"]),
            c["version"],
            int(c["exact"]),
        )
        paths = values.setdefault(key, set())
        paths.update(e["path"] for e in c["evidence"])
    db.execute("DELETE FROM locations WHERE report=?", (report["id"],))
    db.executemany(
        "INSERT INTO locations VALUES(?,?,?,?,?,?)",
        [
            (report["id"], *k, json.dumps(sorted(v), ensure_ascii=False))
            for k, v in values.items()
        ],
    )


def index_report(db, report, import_key=""):
    floor = db.execute("SELECT coalesce(max(seq),0) FROM risk_changes").fetchone()[0]
    db.execute(
        "INSERT INTO scan_meta VALUES(?,?,?,?,?,?,?)",
        (
            report["id"],
            report["product"],
            report["release"],
            report.get("repository", ""),
            report.get("revision", ""),
            floor,
            import_key,
        ),
    )
    index_components(db, report)


def index_issues(db, coord, records):
    db.execute(
        "DELETE FROM issue_keys WHERE source=? AND eco=? AND name=? AND version=?",
        coord,
    )
    db.executemany(
        "INSERT OR IGNORE INTO issue_keys VALUES(?,?,?,?,?,?)",
        (
            (*coord, a["id"], alias)
            for a in records
            for alias in [a["id"], *a.get("aliases", [])]
            if isinstance(alias, str)
        ),
    )


def migrate(db):
    from snippets import with_reviews

    if db.execute("SELECT 1 FROM maintenance WHERE key='release_index_v1'").fetchone():
        return
    db.execute("BEGIN IMMEDIATE")
    if db.execute("SELECT 1 FROM maintenance WHERE key='release_index_v1'").fetchone():
        return
    for row in db.execute("SELECT body FROM reports ORDER BY rowid"):
        index_report(db, with_reviews(json.loads(row[0])))
    for row in db.execute(
        "SELECT source,ecosystem,name,version,body FROM cache WHERE source LIKE 'osv:%'"
    ):
        index_issues(db, tuple(row[:4]), json.loads(row[4]))
    db.execute("INSERT INTO maintenance VALUES('release_index_v1','1')")


def record_changes(db, coord, previous, current, withdrawn, stamp):
    old = {a["id"]: a.get("severity", "") for a in previous}
    new = {a["id"]: a.get("severity", "") for a in current}
    for issue in sorted(old.keys() | new.keys()):
        before, after = old.get(issue), new.get(issue)
        if before == after:
            continue
        if before is None:
            kind = "added"
        elif after is not None:
            kind = "severity"
        else:
            kind = "withdrawn" if issue in withdrawn else "absent"
        db.execute(
            "INSERT INTO risk_changes(source,eco,name,version,issue,change,before,after,observed) VALUES(?,?,?,?,?,?,?,?,?)",
            (*coord, issue, kind, before, after, stamp),
        )
    for issue in withdrawn - old.keys() - new.keys():
        last = db.execute(
            """SELECT change FROM risk_changes WHERE source=? AND eco=? AND name=? AND version=?
            AND issue=? ORDER BY seq DESC LIMIT 1""",
            (*coord, issue),
        ).fetchone()
        if last and last[0] == "absent":
            db.execute(
                """INSERT INTO risk_changes(source,eco,name,version,issue,change,observed)
                VALUES(?,?,?,?,?,'withdrawn',?)""",
                (*coord, issue, stamp),
            )
    index_issues(db, coord, current)


def search(db, owner, source, query, offset):
    q = query.strip()
    if not q or len(q) > 500:
        raise ValueError("Укажите название пакета или идентификатор бюллетеня.")
    name, sep, version = q.rpartition("@")
    if not name or not sep:
        name, version = q, ""
    key = name.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    sql = r"""
    WITH hits AS (
      SELECT p.report,p.eco,p.name,p.version,p.exact,p.paths FROM locations p
       WHERE p.name LIKE ? ESCAPE '\' AND (?='' OR p.version=?)
      UNION
      SELECT p.report,p.eco,p.name,p.version,p.exact,p.paths
       FROM issue_keys k JOIN locations p ON p.eco=k.eco AND p.name=k.name COLLATE BINARY AND p.version=k.version AND p.exact=1
       WHERE k.source=? AND k.alias IN (SELECT ? UNION SELECT cve FROM bdu WHERE id=?)
    )
    SELECT h.*, m.product,m.release,m.repo,m.revision,c.date AS checkedAt
    FROM hits h JOIN owners o ON o.id=h.report JOIN scan_meta m ON m.id=h.report
    LEFT JOIN cache c ON h.exact=1 AND c.source=? AND c.ecosystem=h.eco AND c.name=h.name COLLATE BINARY AND c.version=h.version
    WHERE o.owner=? ORDER BY h.report,h.eco,h.name,h.version,h.exact LIMIT 51 OFFSET ?
    """
    rows = db.execute(
        sql, (key, version, version, source, q, q.upper(), source, owner, offset)
    ).fetchall()
    return {
        "items": [{**dict(r), "paths": json.loads(r["paths"])} for r in rows[:50]],
        "more": len(rows) > 50,
    }


def events(db, owner, source, offset):
    rows = db.execute(
        """SELECT e.*,m.product,m.release,m.id AS report FROM risk_changes e
        JOIN locations p ON p.eco=e.eco AND p.name=e.name COLLATE BINARY AND p.version=e.version AND p.exact=1
        JOIN scan_meta m ON m.id=p.report AND m.floor<e.seq JOIN owners o ON o.id=m.id
        WHERE o.owner=? AND e.source=? ORDER BY e.seq DESC,m.id LIMIT 51 OFFSET ?""",
        (owner, source, offset),
    ).fetchall()
    return {"items": [dict(r) for r in rows[:50]], "more": len(rows) > 50}


def decision_history(db, report):
    rows = db.execute(
        "SELECT * FROM decisions WHERE report=? ORDER BY seq DESC", (report["id"],)
    )
    by_key = {}
    for r in rows:
        by_key.setdefault((r["eco"], r["name"], r["version"], r["issue"]), []).append(
            dict(r)
        )
    for c in report["components"]:
        for a in c["advisories"]:
            history = []
            for alias in {a["id"], *a.get("aliases", [])}:
                history.extend(
                    by_key.get((c["ecosystem"], c["name"], c["version"], alias), [])
                )
            if history:
                a["decisions"] = sorted(history, key=lambda r: r["seq"], reverse=True)
                due = a["decisions"][0]["due"]
                a["reviewDue"] = bool(due and due <= date.today().isoformat())


def save_decision(db, report, data, stamp):
    wanted = (data.get("ecosystem"), data.get("name"), data.get("version"))
    match = next(
        (
            a
            for c in report["components"]
            if (c["ecosystem"], c["name"], c["version"]) == wanted
            for a in c["advisories"]
            if a["id"] == data.get("issue")
        ),
        None,
    )
    if match is None:
        raise ValueError("Уязвимость отсутствует у этого компонента в отчёте.")
    reason, state, due = data.get("reason"), data.get("state"), data.get("due", "")
    if (
        state not in ("investigating", "affected", "unaffected")
        or not isinstance(reason, str)
        or not 1 <= len(reason.strip()) <= 2000
    ):
        raise ValueError("Укажите решение и обоснование до 2000 символов.")
    if not isinstance(due, str) or (
        due and (len(due) != 10 or date.fromisoformat(due).isoformat() != due)
    ):
        raise ValueError("Проверьте дату пересмотра.")
    if state == "unaffected" and not due:
        raise ValueError("Для исключения требуется дата пересмотра.")
    db.execute(
        "INSERT INTO decisions(report,eco,name,version,issue,state,reason,due,recorded) VALUES(?,?,?,?,?,?,?,?,?)",
        (report["id"], *wanted, match["id"], state, reason.strip(), due, stamp),
    )
