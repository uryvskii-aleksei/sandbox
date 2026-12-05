import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from wsgiref.util import setup_testing_defaults

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from catalog import connect, enrich, import_bdu, init_db
from inventory import scan
from policy import evaluate
from service import application_for
from sift import bom, example, make_report
from updates import refresh
from snippets import CATALOG, build, catalog, matches, with_reviews


class SiftTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = Path(tmp.name) / "sift.sqlite"
        init_db(self.db)

    def test_yarn_and_npm(self):
        for yarn in [
            '"x@^1":\n  version "1.2.0"\n  dependencies:\n    y "~2"\ny@~2:\n  version "2.0.1"',
            '__metadata:\n  version: 8\n"x@npm:^1":\n  version: 1.2.0\n  dependencies:\n    y: "npm:~2"\n"y@npm:~2":\n  version: 2.0.1',
        ]:
            result = scan(
                {
                    "client/package.json": '{"dependencies":{"x":"^1","missing":"~4"}}',
                    "yarn.lock": yarn,
                }
            )
            items = {c["name"]: c for c in result["components"]}
            self.assertFalse(items["missing"]["exact"])
            self.assertEqual(items["x"]["version"], "1.2.0")
            self.assertEqual(items["y"]["evidence"][0]["parent"], "x@1.2.0")
        self.assertEqual(
            [c["name"] for c in example()["components"]], ["lodash", "Newtonsoft.Json"]
        )

    def test_nuget_cpm_shadowing_and_conditions(self):
        files = {
            "Directory.Build.props": "<Project><PropertyGroup><V>6.0.0</V></PropertyGroup></Project>",
            "Directory.Packages.props": '<Project><PackageVersion Include="Foo" Version="$(V)"/><PackageVersion Include="Unused" Version="1"/></Project>',
            "a/app.csproj": '<Project><PackageReference Include="Foo"/></Project>',
            "b/app.csproj": '<Project><PackageReference Include="Foo" VersionOverride="[7.0.0]"/></Project>',
        }
        rows = scan(files)["components"]
        self.assertEqual(
            [(c["name"], c["version"], c["exact"]) for c in rows],
            [("Foo", "6.0.0", False), ("Foo", "7.0.0", True)],
        )
        files["a/packages.lock.json"] = (
            '{"dependencies":{"net8.0":{"Foo":{"type":"Direct","resolved":"6.1.0"},"Bar":{"type":"Transitive","resolved":"3.0.0"}}}}'
        )
        self.assertEqual(
            {c["version"] for c in scan(files)["components"]},
            {"6.1.0", "3.0.0", "7.0.0"},
        )

    def test_other_languages(self):
        r = scan(
            {
                "go.mod": "module example.org/app\nrequire example.org/pkg v1.2.3\nreplace example.org/pkg => example.org/fork v1.4.0",
                "composer.lock": '{"packages":[{"name":"a/b","version":"v2.0.0","license":["MIT"]}]}',
                "requirements.txt": "requests==2.28.0\nflask>=2.2",
            }
        )
        self.assertEqual(
            {(c["name"], c["exact"]) for c in r["components"]},
            {
                ("example.org/fork", True),
                ("a/b", True),
                ("requests", True),
                ("flask", False),
            },
        )

    def test_cpp_shifted_fragment_review(self):
        ref = {
            "repo": "local/sample",
            "commit": "sample",
            "files": ["ref.cpp"],
            "name": "Unit",
            "license": "MIT",
            "version": "1.2.3",
        }
        source = "\n".join(
            f"int value_{i} = transform({i}, other_{i});" for i in range(40)
        )
        index = build([ref], lambda _: source.encode())
        excerpt = (
            "\n/* other prefix */\n"
            + source.splitlines()[8]
            + "\n"
            + "\n".join(source.splitlines()[9:26])
        )
        result = matches("product.cpp", excerpt, index)
        self.assertTrue(result)
        m = result[0]
        self.assertGreater(m["refFirst"], m["first"])
        report = {"components": [], "snippets": [m]}
        self.assertEqual(with_reviews(report)["components"], [])
        m["decision"] = "accepted"
        item = with_reviews(report)["components"][0]
        self.assertFalse(item["exact"])
        self.assertEqual(item["licenses"], ["MIT"])
        self.assertFalse(matches("short.h", "int x = 10;", index))

    def test_numeric_tables_do_not_identify_a_library(self):
        ref = dict(
            name="Codec",
            repo="fixture/codec",
            commit="1" * 40,
            files=["reader.c"],
            license="MIT",
            version="1",
        )
        # Такие таблицы встречаются у независимых реализаций одного стандарта.
        numbers = ", ".join(f"0x{n:02x}u, {n}" for n in range(110))
        source = (
            "int read_code(int offset) { return offset + 1; }\nstatic const int length[] = {"
            + numbers
            + "};"
        )
        index = build([ref], lambda _: source.encode())
        self.assertFalse(
            matches("other.c", "unsigned map[] = {" + numbers + "}; static", index)
        )
        # Настоящий общий участок сохраняет атрибуцию вместе с таблицей.
        self.assertTrue(matches("vendored.c", source, index))

    def test_bundled_snippet_catalog_matches_manifest(self):
        manifest = json.loads((CATALOG / "sources.json").read_text())
        expected = [
            (
                lib["name"],
                lib["repo"],
                lib["commit"],
                lib["version"],
                lib["license"],
                path,
            )
            for lib in manifest
            for path in lib["files"]
        ]
        docs = catalog()["documents"]
        self.assertEqual(
            [
                (
                    d["name"],
                    d["repo"],
                    d["commit"],
                    d["version"],
                    d["license"],
                    d["path"],
                )
                for d in docs
            ],
            expected,
        )
        self.assertEqual(len(set(expected)), len(docs))
        for doc in docs:
            self.assertRegex(doc["commit"], r"^[0-9a-f]{40}$")
            self.assertRegex(doc["sha256"], r"^[0-9a-f]{64}$")
        self.assertEqual(
            {v[0] for postings in catalog()["hashes"].values() for v in postings},
            set(range(len(docs))),
        )

    def test_spdx_policy(self):
        for expr, status in [
            ("MIT", "clear"),
            ("MIT AND GPL-2.0-only", "blocked"),
            ("MIT OR GPL-2.0-only", "clear"),
            ("(MIT OR Apache-2.0) AND GPL-2.0-only", "blocked"),
            ("GPL-2.0-only WITH Classpath-exception-2.0", "review"),
            ("NOASSERTION", "review"),
            ("MIT OR", "review"),
        ]:
            self.assertEqual(evaluate(expr, {"GPL-2.0-only"}), status)

    def test_partial_and_export(self):
        report = make_report(
            {
                "product": "А",
                "release": "v1",
                "files": {
                    "x/package.json": "{",
                    "package.json": '{"dependencies":{"x":"^4.2.0"}}',
                },
            },
            self.db,
        )
        self.assertTrue(report["warnings"])
        b = bom(report)
        self.assertNotIn("version", b["components"][0])
        self.assertEqual(
            b["components"][0]["evidence"]["occurrences"],
            [{"location": "package.json"}],
        )
        self.assertFalse(scan({"bad.csproj": "<!DOCTYPE x><Project/>"})["components"])

    def test_refresh_cache_and_bdu(self):
        with connect(self.db) as db:
            db.execute("INSERT INTO watch VALUES('npm','x','1.0.0',0)")
        import_bdu(
            self.db,
            io.BytesIO(
                b"<vuls><vul><identifier>BDU:2020-01234</identifier><identifiers><identifier>CVE-2020-1234</identifier></identifiers></vul></vuls>"
            ),
        )

        def provider(url, **opts):
            if "payload" not in opts:
                return {"license": "MIT"}
            if "page_token" in opts["payload"]:
                return {"vulns": [{"id": "TEST-2", "withdrawn": "2025-01-01"}]}
            return {
                "vulns": [{"id": "TEST-1", "aliases": ["CVE-2020-1234"]}],
                "next_page_token": "p",
            }

        self.assertEqual(refresh(self.db, provider)["checked"], 1)
        r = scan({"package.json": '{"dependencies":{"x":"1.0.0"}}'})

        def offline(*args, **kwargs):
            raise OSError("offline")

        enrich(r, self.db, True, offline)
        c = r["components"][0]
        self.assertEqual(c["status"], "cached")
        self.assertEqual(c["licenses"], ["MIT"])
        self.assertEqual(c["advisories"][0]["bdu"], {"BDU:2020-01234": ""})
        self.assertTrue(r["warnings"])

    def test_hosted_workspace_boundary(self):
        app = application_for(self.db)

        def call(route, data=None, cookie="", origin="https://amodu.ru"):
            env = {}
            setup_testing_defaults(env)
            raw = json.dumps(data).encode()
            env.update(
                PATH_INFO=route,
                HTTP_HOST="amodu.ru",
                HTTP_ORIGIN=origin,
                HTTP_COOKIE=cookie,
                CONTENT_LENGTH=str(len(raw)),
                CONTENT_TYPE="application/json",
                REQUEST_METHOD="POST" if data is not None else "GET",
            )
            env["wsgi.input"] = io.BytesIO(raw)
            result = []
            body = json.loads(
                b"".join(
                    app(
                        env,
                        lambda status, headers: result.extend([status, dict(headers)]),
                    )
                )
            )
            return (result[0], result[1], body)

        data = {
            "product": "Тест",
            "release": "1",
            "files": {"package.json": '{"dependencies":{"lib":"1.2.3"}}'},
        }
        # Прежний закрытый журнал можно забрать только предъявив его cookie.
        import hashlib

        old_key = "1" * 64
        earlier = make_report(
            data, self.db, hashlib.sha256(old_key.encode()).hexdigest()
        )
        credentials = {"email": "Участник+Проект@команда.рф", "password": "я"}
        self.assertTrue(call("/api/reports", data)[0].startswith("401"))
        status, headers, user = call("/api/auth/register", credentials)
        self.assertTrue(status.startswith("201"))
        cookie = headers["Set-Cookie"].split(";")[0]
        self.assertIn("HttpOnly", headers["Set-Cookie"])
        self.assertIn("Secure", headers["Set-Cookie"])
        self.assertEqual(call("/api/auth/me", cookie=cookie)[2], user)
        self.assertEqual(call("/api/reports", cookie=cookie)[2], [])
        self.assertTrue(call("/api/auth/register", credentials)[0].startswith("409"))
        self.assertTrue(
            call("/api/auth/login", {**credentials, "password": "wrong"})[0].startswith(
                "401"
            )
        )
        self.assertTrue(
            call("/api/reports", data, cookie, origin="https://example.org")[
                0
            ].startswith("403")
        )
        self.assertTrue(
            call("/api/auth/login", credentials, origin="https://example.org")[
                0
            ].startswith("403")
        )
        status, _, r = call("/api/reports", data, cookie)
        self.assertTrue(status.startswith("201"))
        route = "/api/reports/" + r["id"]
        self.assertEqual(call(route, cookie=cookie)[2]["product"], "Тест")
        self.assertEqual(
            call(route + "/sbom", cookie=cookie)[2]["bomFormat"], "CycloneDX"
        )
        second = call(
            "/api/auth/register", {"email": "другой@локальный", "password": " "}
        )[1]["Set-Cookie"].split(";")[0]
        for suffix in ("", "/sbom", "/review"):
            self.assertTrue(
                call(
                    route + suffix,
                    {"decision": "accepted"} if suffix == "/review" else None,
                    second,
                )[0].startswith("404")
            )
        self.assertEqual(call("/api/reports", cookie=second)[2], [])
        # Вход на другом устройстве восстанавливает тот же журнал.
        status, headers, user2 = call(
            "/api/auth/login", {**credentials, "email": credentials["email"].upper()}
        )
        self.assertTrue(status.startswith("200"))
        other_device = headers["Set-Cookie"].split(";")[0]
        self.assertEqual(user2, user)
        self.assertEqual(call(route, cookie=other_device)[2]["id"], r["id"])
        self.assertTrue(call("/api/auth/logout", {}, cookie)[0].startswith("200"))
        self.assertTrue(call(route, cookie=cookie)[0].startswith("401"))
        self.assertEqual(call(route, cookie=other_device)[2]["id"], r["id"])
        call("/api/auth/login", credentials, "sift_space=" + old_key)
        self.assertEqual(len(call("/api/reports", cookie=other_device)[2]), 2)
        self.assertEqual(
            call("/api/reports/" + earlier["id"], cookie=other_device)[2]["id"],
            earlier["id"],
        )
