"""HTTP-интерфейс. Отчёты доступны владельцу через закрытую сессию."""

import json
import os
import re
import sqlite3
import time
from contextlib import closing
from http import HTTPStatus
from http.cookies import SimpleCookie
from socketserver import ThreadingMixIn
from urllib.parse import parse_qs, urlsplit
from wsgiref.simple_server import WSGIServer, make_server

from accounts import AuthError, authenticate, cookie_value, session
from catalog import connect, enrich, now
from release_store import (
    decision_history,
    events,
    index_components,
    save_decision,
    search,
)
from release_views import combined_report, compare, dependency_paths
from snippets import catalog, with_reviews
from policy import apply
from updates import tick
from sift import WEB, MAX_BYTES, bom, compact, example, make_report, summary

MIME = {
    "index.html": "text/html",
    "style.css": "text/css",
    "app.js": "text/javascript",
    "release.js": "text/javascript",
    "mark.svg": "image/svg+xml",
}


def application_for(path, local=False):
    def app(env, start):
        route = env.get("PATH_INFO", "/")
        method = env["REQUEST_METHOD"]
        cookie = SimpleCookie()
        cookie.load(env.get("HTTP_COOKIE", ""))
        token = cookie["sift_session"].value if "sift_session" in cookie else ""
        legacy = cookie["sift_space"].value if "sift_space" in cookie else ""
        headers = [
            ("Cache-Control", "no-store"),
            ("X-Content-Type-Options", "nosniff"),
            ("Referrer-Policy", "no-referrer"),
            (
                "Content-Security-Policy",
                "default-src 'self'; connect-src 'self' https://raw.githubusercontent.com; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
            ),
        ]

        def respond(code, value, mime="application/json"):
            body = value if isinstance(value, bytes) else compact(value).encode()
            start(
                f"{code} {HTTPStatus(code).phrase}",
                headers
                + [
                    ("Content-Type", mime + "; charset=utf-8"),
                    ("Content-Length", str(len(body))),
                ],
            )
            return [body]

        try:
            host = env.get("HTTP_HOST", "")
            if local and host.split(":")[0] not in ("127.0.0.1", "localhost"):
                return respond(403, {"error": "Требуется локальный адрес."})
            if route.startswith("/api/auth/"):
                action = route.removeprefix("/api/auth/")
                if method == "GET" and action == "me":
                    user = session(path, token)
                    return respond(200, {"email": user["email"] if user else None})
                if method != "POST" or action not in ("register", "login", "logout"):
                    return respond(404, {"error": "Страница не найдена."})
                origin = env.get("HTTP_ORIGIN")
                if (origin and urlsplit(origin).netloc != host) or env.get(
                    "CONTENT_TYPE", ""
                ).split(";")[0] != "application/json":
                    return respond(403, {"error": "Запрос должен исходить из Sift."})
                length = int(env.get("CONTENT_LENGTH") or 0)
                if not 0 < length <= 65536:
                    return respond(413, {"error": "Превышен размер запроса."})
                data = json.loads(env["wsgi.input"].read(length))
                if not isinstance(data, dict):
                    raise ValueError("Ожидался объект JSON.")
                email, new_token = authenticate(
                    path, action, data, token, legacy, env.get("REMOTE_ADDR", ""), local
                )
                headers.append(
                    (
                        "Set-Cookie",
                        (
                            cookie_value(new_token, local)
                            if new_token
                            else cookie_value("", local, 0)
                        ),
                    )
                )
                if legacy:
                    headers.append(
                        (
                            "Set-Cookie",
                            cookie_value("", local, 0).replace(
                                "sift_session=", "sift_space=", 1
                            ),
                        )
                    )
                return respond(201 if action == "register" else 200, {"email": email})
            if (
                route == "/api/portfolio"
                or route == "/api/reports"
                or route.startswith("/api/reports/")
            ):
                user = session(path, token)
                if not user:
                    return respond(
                        401, {"error": "Войдите, чтобы открыть свои сканирования."}
                    )
                owner = user["id"]
            if method == "POST" and route in ("/api/update/osv", "/api/update/bdu"):
                if env.get("CONTENT_TYPE", "").split(";")[0] != "application/json":
                    return respond(415, {"error": "Требуется JSON-запрос."})
                return respond(200, tick(path, route.rsplit("/", 1)[-1]))

            def owned(db, ident):
                row = db.execute(
                    "SELECT body FROM reports JOIN owners USING(id) WHERE id=? AND owner=?",
                    (ident, owner),
                ).fetchone()
                return json.loads(row[0]) if row else None

            if method == "GET":
                asset = route.lstrip("/") or "index.html"
                if asset in MIME:
                    return respond(200, (WEB / asset).read_bytes(), MIME[asset])
                if route == "/api/corpus":
                    return respond(200, catalog()["documents"])
                if route == "/api/example":
                    report = example()
                    apply(report)
                    return respond(200, report)
                with closing(connect(path)) as db:
                    params = parse_qs(env.get("QUERY_STRING", ""), max_num_fields=15)

                    def param(key, default=""):
                        return params.get(key, [default])[0]

                    source = "osv:" + os.getenv("SIFT_OSV_URL", "https://api.osv.dev")
                    if route == "/api/reports/due":
                        rows = db.execute(
                            """SELECT d.*,m.product,m.release FROM decisions d
                            JOIN scan_meta m ON m.id=d.report JOIN owners o ON o.id=d.report
                            WHERE o.owner=? AND d.due<>'' AND d.due<=date('now') AND d.seq=(
                              SELECT max(latest.seq) FROM decisions latest WHERE latest.report=d.report
                              AND latest.eco=d.eco AND latest.name=d.name AND latest.version=d.version AND latest.issue=d.issue)
                            ORDER BY d.due,d.seq LIMIT 51 OFFSET ?""",
                            (owner, max(0, int(param("offset", "0")))),
                        ).fetchall()
                        return respond(
                            200,
                            {
                                "items": [dict(r) for r in rows[:50]],
                                "more": len(rows) > 50,
                            },
                        )
                    if route in ("/api/reports/search", "/api/reports/events"):
                        offset = int(param("offset", "0"))
                        if not 0 <= offset <= 10000000:
                            raise ValueError("Некорректная страница.")
                        if route.endswith("/events"):
                            return respond(200, events(db, owner, source, offset))
                        return respond(
                            200, search(db, owner, source, param("q"), offset)
                        )
                    if route == "/api/reports/compare":
                        left, right = owned(db, param("base")), owned(
                            db, param("target")
                        )
                        if not left or not right:
                            return respond(404, {"error": "Отчёт не найден."})
                        return respond(
                            200, compare(with_reviews(left), with_reviews(right))
                        )
                    extra = re.fullmatch(
                        r"/api/reports/([a-f0-9-]{36})/(paths|release|release/sbom)",
                        route,
                    )
                    if extra:
                        r = owned(db, extra[1])
                        if not r:
                            return respond(404, {"error": "Отчёт не найден."})
                        if extra[2] == "paths":
                            r = with_reviews(r)
                            index = int(param("component", "-1"))
                            if not 0 <= index < len(r["components"]):
                                raise ValueError("Компонент отсутствует.")
                            return respond(200, dependency_paths(r, index))
                        aggregate = combined_report(db, owner, r)
                        enrich(aggregate, path, False)
                        if extra[2].endswith("/sbom"):
                            headers.append(
                                (
                                    "Content-Disposition",
                                    'attachment; filename="release.cdx.json"',
                                )
                            )
                            return respond(200, bom(aggregate))
                        return respond(200, aggregate)
                    if route == "/api/portfolio":
                        rows = db.execute(
                            "SELECT body FROM reports JOIN owners USING(id) WHERE owner=? ORDER BY reports.rowid DESC LIMIT 51",
                            (owner,),
                        ).fetchall()
                        result = []
                        for row in rows[:50]:
                            r = with_reviews(json.loads(row[0]))
                            enrich(r, path, False)
                            apply(r)
                            result.append(
                                {
                                    **summary(r),
                                    "items": [
                                        {
                                            "name": c["name"],
                                            "version": c["version"],
                                            "ecosystem": c["ecosystem"],
                                            "licenses": c["licenses"],
                                            "policy": c["policy"],
                                            "issues": [
                                                a["id"] for a in c["advisories"]
                                            ],
                                            "state": c["status"],
                                        }
                                        for c in r["components"]
                                    ],
                                    "snippets": [
                                        {
                                            "name": m["reference"]["name"],
                                            "decision": m["decision"],
                                            "path": m["path"],
                                        }
                                        for m in r.get("snippets", [])
                                    ],
                                }
                            )
                        return respond(200, {"reports": result, "more": len(rows) > 50})
                    if route == "/api/sources":
                        return respond(
                            200,
                            dict(
                                db.execute(
                                    "SELECT key,value FROM maintenance WHERE key IN ('bdu_updated','bdu_checked','osv_updated')"
                                ).fetchall()
                            ),
                        )
                    if route == "/api/reports":
                        source = "osv:" + os.getenv(
                            "SIFT_OSV_URL", "https://api.osv.dev"
                        )
                        rows = db.execute(
                            """
                            SELECT summary, (SELECT count(DISTINCT json_extract(hit.value,'$.id'))
                              FROM report_parts p JOIN cache c ON c.ecosystem=p.eco AND c.name=p.name
                               AND c.version=p.version AND c.source=?
                              JOIN json_each(c.body) hit WHERE p.id=reports.id) AS findings
                            FROM reports JOIN owners USING(id) WHERE owner=? ORDER BY reports.rowid DESC
                        """,
                            (source, owner),
                        )
                        return respond(
                            200, [{**json.loads(r[0]), "findings": r[1]} for r in rows]
                        )
                    match = re.fullmatch(r"/api/reports/([a-f0-9-]{36})(/sbom)?", route)
                    if match:
                        row = db.execute(
                            "SELECT body FROM reports JOIN owners USING(id) WHERE id=? AND owner=?",
                            (match[1], owner),
                        ).fetchone()
                        if row:
                            report = with_reviews(json.loads(row[0]))
                            enrich(report, path, False)
                            apply(report)
                            decision_history(db, report)
                            db.execute(
                                "UPDATE reports SET summary=? WHERE id=?",
                                (compact(summary(report)), match[1]),
                            )
                            db.commit()
                            if match[2]:
                                headers.append(
                                    (
                                        "Content-Disposition",
                                        'attachment; filename="sift.cdx.json"',
                                    )
                                )
                                return respond(200, bom(report))
                            return respond(200, report)
            review = re.fullmatch(r"/api/reports/([a-f0-9-]{36})/review", route)
            triage = re.fullmatch(r"/api/reports/([a-f0-9-]{36})/decisions", route)
            if method == "POST" and (route == "/api/reports" or review or triage):
                origin = env.get("HTTP_ORIGIN")
                if (origin and urlsplit(origin).netloc != host) or env.get(
                    "CONTENT_TYPE", ""
                ).split(";")[0] != "application/json":
                    return respond(
                        403, {"error": "Требуется JSON-запрос с адреса приложения."}
                    )
                size = int(env.get("CONTENT_LENGTH") or 0)
                if not 0 < size <= 2 * MAX_BYTES:
                    return respond(
                        413, {"error": "Максимальный размер манифестов — 32 МиБ."}
                    )
                if not local and route == "/api/reports":
                    with closing(connect(path)) as db, db:
                        if (
                            db.execute("PRAGMA page_count").fetchone()[0]
                            * db.execute("PRAGMA page_size").fetchone()[0]
                            > 256 * 1024**2
                        ):
                            return respond(
                                507, {"error": "Хранилище пилота заполнено."}
                            )
                        db.execute("BEGIN IMMEDIATE")
                        period = int(time.time()) // 3600
                        key = "uploads-" + str(period)
                        db.execute(
                            "DELETE FROM maintenance WHERE key LIKE 'uploads-%' AND key<>?",
                            (key,),
                        )
                        row = db.execute(
                            "SELECT value FROM maintenance WHERE key=?", (key,)
                        ).fetchone()
                        count = int(row[0]) if row else 0
                        if count >= 60:
                            return respond(
                                429, {"error": "Часовой лимит сканирований исчерпан."}
                            )
                        db.execute(
                            "INSERT OR REPLACE INTO maintenance VALUES(?,?)",
                            (key, str(count + 1)),
                        )
                data = json.loads(env["wsgi.input"].read(size))
                if not isinstance(data, dict):
                    raise ValueError("Ожидался объект JSON.")
                if triage:
                    with closing(connect(path)) as db, db:
                        db.execute("BEGIN IMMEDIATE")
                        r = owned(db, triage[1])
                        if not r:
                            return respond(404, {"error": "Отчёт не найден."})
                        enrich(r, path, False)
                        save_decision(db, r, data, now())
                    return respond(201, {"saved": True})
                if review:
                    decision = data.get("decision")
                    if decision not in ("accepted", "rejected", "pending"):
                        raise ValueError("Неизвестное решение.")
                    with closing(connect(path)) as db, db:
                        db.execute("BEGIN IMMEDIATE")
                        row = db.execute(
                            "SELECT body FROM reports JOIN owners USING(id) WHERE owner=? AND id=?",
                            (owner, review[1]),
                        ).fetchone()
                        if not row:
                            return respond(404, {"error": "Отчёт не найден."})
                        report = json.loads(row[0])
                        hit = next(
                            (
                                h
                                for h in report.get("snippets", [])
                                if h["id"] == data.get("id")
                            ),
                            None,
                        )
                        if hit is None:
                            return respond(404, {"error": "Совпадение не найдено."})

                        def region(m):
                            return m.get("region", (m["path"], m["first"], m["last"]))

                        if decision == "accepted":
                            for alt in report["snippets"]:
                                if (
                                    region(alt) == region(hit)
                                    and alt["id"] != hit["id"]
                                    and alt["decision"] == "accepted"
                                ):
                                    alt["decision"] = "pending"
                        hit["decision"] = decision
                        body = compact(report)
                        with_reviews(report)
                        index_components(db, report)
                        db.execute(
                            "UPDATE reports SET body=?,summary=? WHERE id=?",
                            (body, compact(summary(report)), review[1]),
                        )
                    return respond(200, {"decision": decision})
                # Крупные списки перепроверяет планировщик частями.
                return respond(201, make_report(data, path, owner, defer=not local))
            return respond(404, {"error": "Страница или отчёт не найдены."})
        except AuthError as exc:
            return respond(exc.status, {"error": str(exc)})
        except (ValueError, RecursionError) as exc:
            return respond(400, {"error": str(exc)[:600]})
        except (sqlite3.Error, OSError):
            return respond(503, {"error": "Хранилище временно недоступно."})

    return app


def serve_local(path, port):
    class Server(ThreadingMixIn, WSGIServer):
        daemon_threads = True

    with make_server(
        "127.0.0.1", port, application_for(path, local=True), server_class=Server
    ) as http:
        print(f"Sift  http://127.0.0.1:{http.server_port}", flush=True)
        http.serve_forever()
