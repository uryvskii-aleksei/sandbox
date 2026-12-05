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
from urllib.parse import urlsplit
from wsgiref.simple_server import WSGIServer, make_server

from accounts import AuthError, authenticate, cookie_value, session
from catalog import connect, enrich
from snippets import catalog, with_reviews
from policy import apply
from updates import tick
from sift import WEB, MAX_BYTES, bom, compact, example, make_report, summary

MIME = {
    "index.html": "text/html",
    "style.css": "text/css",
    "app.js": "text/javascript",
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
                "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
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
            if method == "POST" and (route == "/api/reports" or review):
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
                if not local and not review:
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
                        hit["decision"] = decision
                        body = compact(report)
                        db.execute(
                            "UPDATE reports SET body=?,summary=? WHERE id=?",
                            (body, compact(summary(with_reviews(report))), review[1]),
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
