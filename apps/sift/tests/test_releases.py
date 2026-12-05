"""Проверки на границе CLI, API, обновления реестра и хранения отчётов."""

import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from urllib.parse import urlencode
from wsgiref.util import setup_testing_defaults

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))
from catalog import connect, enrich, import_bdu, init_db
from release_views import dependency_paths
from service import application_for
from snippets import build, matches


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.db = Path(self.temp.name) / "sift.sqlite"
        init_db(self.db)
        self.app = application_for(self.db)
        self.cookie = ""
        self.cookie = self.register("one")

    def call(self, route, data=None, params=None):
        env = {}
        setup_testing_defaults(env)
        raw = json.dumps(data).encode()
        env.update(
            PATH_INFO="/api/" + route,
            HTTP_HOST="amodu.ru",
            HTTP_ORIGIN="https://amodu.ru",
            HTTP_COOKIE=self.cookie,
            CONTENT_TYPE="application/json",
            CONTENT_LENGTH=str(len(raw)),
            REQUEST_METHOD="GET" if data is None else "POST",
            QUERY_STRING=urlencode(params or {}),
        )
        env["wsgi.input"] = io.BytesIO(raw)
        result = []
        body = json.loads(
            b"".join(
                self.app(
                    env,
                    lambda status, headers: result.extend(
                        [int(status[:3]), dict(headers)]
                    ),
                )
            )
        )
        return result[0], body, result[1]

    def register(self, who):
        status, _, headers = self.call(
            "auth/register", {"email": who + "@example.test", "password": "a"}
        )
        self.assertEqual(status, 201)
        return headers["Set-Cookie"].split(";")[0]

    def api(self, route, data=None, **params):
        code, body, _ = self.call(route, data, params)
        self.assertIn(code, [200, 201], body)
        return body

    def scan(self, dependencies=None, **overrides):
        data = {
            "product": "Product",
            "release": "1",
            "files": {
                "package.json": json.dumps(
                    {"dependencies": dependencies or {"lib": "1.2.3"}}
                )
            },
        }
        return self.api("reports", {**data, **overrides})

    def test_cli_license_exit_and_trace(self):
        src = Path(self.temp.name) / "src"
        src.mkdir()
        pkg = {"name": "a/b", "version": "1.2.3", "license": ["MIT"]}
        manifest = src / "composer.lock"
        manifest.write_text(json.dumps({"packages": [pkg]}))
        f = src / "policy.json"

        def run(*flags):
            return subprocess.run(
                [
                    sys.executable,
                    str(APP / "sift.py"),
                    "--db",
                    str(self.db),
                    "scan",
                    str(src),
                    "--product",
                    "P",
                    "--release",
                    "1",
                    "--policy",
                    str(f),
                    *flags,
                ],
                capture_output=True,
                text=True,
            )

        f.write_text(json.dumps({"revision": "v1", "deny": ["MIT"], "unknown": "fail"}))
        self.assertEqual(run().returncode, 0)
        blocked = run("--check")
        self.assertEqual(blocked.returncode, 3)
        self.assertIn("composer.lock", blocked.stderr)
        body = json.loads(blocked.stdout)
        self.assertEqual(body["components"][0]["policyEvidence"]["matched"], ["MIT"])
        self.assertEqual(body["rules"]["revision"], "v1")
        pkg["license"] = ["MIT OR Apache-2.0"]
        manifest.write_text(json.dumps({"packages": [pkg]}))
        self.assertEqual(run("--check").returncode, 0)
        pkg.pop("license")
        manifest.write_text(json.dumps({"packages": [pkg]}))
        self.assertEqual(run("--check").returncode, 3)
        f.write_text('{"revision":"v2","deny":[],"unknown":"allow"}')
        self.assertEqual(run("--check").returncode, 0)
        f.write_text("{}")
        self.assertEqual(run("--check").returncode, 1)

    def test_search_history_paging_and_isolation(self):
        oldest = self.scan({"@scope/target": "1.2.3", "range": "^3.0.0"})
        for i in range(50):
            self.scan({"extra": "1.2.3"}, release=str(i))
        page = self.api("reports/search", q="@scope/target@1.2.3")
        self.assertEqual([r["report"] for r in page["items"]], [oldest["id"]])
        self.assertEqual(page["items"][0]["paths"], ["package.json"])
        self.assertFalse(self.api("reports/search", q="range")["items"][0]["exact"])
        self.scan({"extra": "1.2.3"})
        first = self.api("reports/search", q="extra")
        self.assertTrue(first["more"])
        last = self.api("reports/search", q="extra", offset=50)
        self.assertEqual(len(last["items"]), 1)
        self.assertNotIn(
            last["items"][0]["report"], {r["report"] for r in first["items"]}
        )
        self.cookie = self.register("two")
        self.assertEqual(self.api("reports/search", q="@scope/target")["items"], [])
        self.assertEqual(self.call("reports/" + oldest["id"] + "/release")[0], 404)

    def test_comparison_and_release_sources(self):
        a = self.scan(
            {"lib": "1.2.3", "first": "1.0.0"}, repository="client", revision="aaa"
        )
        b = self.scan(
            {"lib": "2.0.0", "new": "1.0.0"}, repository="client", revision="bbb"
        )
        c = self.scan(
            {"lib": "2.0.0", "server": "1.0.0"}, repository="api", revision="ccc"
        )
        diff = self.api("reports/compare", base=a["id"], target=b["id"])
        self.assertEqual(
            {r["change"] for r in diff["changes"]}, {"version", "added", "removed"}
        )
        self.assertEqual(
            self.api("reports/compare", base=b["id"], target=b["id"])["changes"], []
        )
        rel = self.api("reports/" + c["id"] + "/release")
        self.assertEqual({s["revision"] for s in rel["sources"]}, {"bbb", "ccc"})
        self.assertEqual(
            {x["name"] for x in rel["components"]}, {"lib", "new", "server"}
        )
        lib = next(x for x in rel["components"] if x["name"] == "lib")
        self.assertEqual({e["repository"] for e in lib["evidence"]}, {"client", "api"})
        self.assertEqual(
            len(self.api("reports/" + c["id"] + "/release/sbom")["components"]), 3
        )
        self.cookie = self.register("other")
        self.assertEqual(
            self.call("reports/compare", params={"base": a["id"], "target": c["id"]})[
                0
            ],
            404,
        )

    def test_yarn_paths_include_two_roots_and_cycle(self):
        yarn = 'a@1:\n  version "1.0.0"\n  dependencies:\n    shared "1"\nb@1:\n  version "1.0.0"\n  dependencies:\n    shared "1"\nshared@1:\n  version "1.0.0"\n  dependencies:\n    a "1"'
        r = self.scan(
            files={
                "package.json": '{"dependencies":{"a":"1","b":"1"}}',
                "yarn.lock": yarn,
            }
        )
        i = next(i for i, c in enumerate(r["components"]) if c["name"] == "shared")
        paths = self.api("reports/" + r["id"] + "/paths", component=i)["paths"]
        self.assertEqual(
            {tuple(x["nodes"]) for x in paths if x["state"] == "complete"},
            {("a@1.0.0", "shared@1.0.0"), ("b@1.0.0", "shared@1.0.0")},
        )
        self.assertIn("cycle", {x["state"] for x in paths})

    def test_sbom_coordinates_graph_retry_and_invalid_input(self):
        doc = {
            "bomFormat": "CycloneDX",
            "specVersion": "1.6",
            "metadata": {"component": {"bom-ref": "root"}},
            "components": [
                {
                    "name": "Core",
                    "version": "1.0",
                    "bom-ref": "a",
                    "purl": "pkg:maven/org.Example/Core@1.0",
                    "licenses": [{"expression": "MIT"}],
                },
                {"name": "serde", "bom-ref": "b", "purl": "pkg:cargo/serde@1.2.3"},
                {"name": "serde", "bom-ref": "c", "purl": "pkg:cargo/serde@2.0.0"},
                {"name": "unspecified", "bom-ref": "d"},
            ],
            "dependencies": [
                {"ref": "root", "dependsOn": ["a"]},
                {"ref": "a", "dependsOn": ["b", "lost"]},
            ],
        }
        args = {"product": "P", "release": "1", "repository": "backend", "sbom": doc}
        r = self.api("reports", args)
        self.assertEqual(self.api("reports", args)["id"], r["id"])
        self.assertEqual(len(self.api("reports")), 1)
        self.assertTrue(r["warnings"])
        self.assertEqual(
            [c["name"] for c in r["components"] if not c["exact"]], ["unspecified"]
        )
        sbom = self.api("reports/" + r["id"] + "/sbom")
        self.assertIn({"ref": "a", "dependsOn": ["b"]}, sbom["dependencies"])
        self.assertTrue(
            any(
                "org.Example:Core" in x["nodes"][0]
                for x in dependency_paths(r, 1)["paths"]
            )
        )
        doc["components"][1]["bom-ref"] = "a"
        self.assertEqual(self.call("reports", args)[0], 400)
        self.assertEqual(len(self.api("reports")), 1)

    def test_updates_fixes_triage_and_aliases(self):
        r = self.scan()
        other = self.scan(release="2")
        advisory = {
            "id": "GHSA-test",
            "aliases": ["CVE-2025-1234"],
            "database_specific": {"severity": "HIGH"},
            "affected": [
                {
                    "package": {"name": "lib", "ecosystem": "npm"},
                    "ranges": [
                        {
                            "type": "SEMVER",
                            "events": [
                                {"introduced": "0"},
                                {"fixed": "1.2.4"},
                                {"introduced": "2.0.0"},
                                {"fixed": "2.0.2"},
                            ],
                        }
                    ],
                }
            ],
        }
        current = [advisory]

        def provider(url, **opts):
            if "payload" in opts:
                return {"vulns": current}
            if url.endswith("/1.2.4"):
                return {"name": "lib", "version": "1.2.4"}
            return {"license": "MIT"}

        def update(request=provider):
            enrich(
                {
                    "components": [
                        {
                            "name": "lib",
                            "version": "1.2.3",
                            "exact": True,
                            "ecosystem": "npm",
                            "licenses": [],
                            "advisories": [],
                        }
                    ],
                    "warnings": [],
                },
                self.db,
                True,
                request,
            )

        update()
        import_bdu(
            self.db,
            io.BytesIO(
                b"<vuls><vul><identifier>BDU:2025-01234</identifier><identifiers><identifier>CVE-2025-1234</identifier></identifiers></vul></vuls>"
            ),
        )
        for q in ["GHSA-test", "cve-2025-1234", "BDU:2025-01234"]:
            self.assertEqual(len(self.api("reports/search", q=q)["items"]), 2)
        path = "reports/" + r["id"]
        item = self.api(path)["components"][0]["advisories"][0]
        self.assertEqual(item["fixes"], [{"version": "1.2.4", "branch": "same-major"}])
        decision = {
            "ecosystem": "npm",
            "name": "lib",
            "version": "1.2.3",
            "issue": "GHSA-test",
            "reason": "Проверено для этой сборки",
            "state": "unaffected",
            "due": "2020-03-01",
        }
        self.api(path + "/decisions", decision)
        self.assertTrue(self.api(path)["components"][0]["advisories"][0]["reviewDue"])
        self.assertEqual(
            [x["report"] for x in self.api("reports/due")["items"]], [r["id"]]
        )
        self.assertNotIn(
            "decisions",
            self.api("reports/" + other["id"])["components"][0]["advisories"][0],
        )
        update()

        def unavailable(*args, **kwargs):
            raise OSError("offline")

        update(unavailable)
        self.assertEqual(len(self.api("reports/events")["items"]), 4)
        advisory["database_specific"]["severity"] = "CRITICAL"
        update()
        current.clear()
        update()
        current.append({"id": "GHSA-test", "withdrawn": "2026-01-01"})
        update()
        update()
        changes = [
            e["change"]
            for e in self.api("reports/events")["items"]
            if e["report"] == r["id"]
        ]
        self.assertEqual(
            changes, ["withdrawn", "absent", "severity", "bdu-linked", "added"]
        )
        self.cookie = self.register("external")
        self.assertEqual(self.api("reports/events")["items"], [])
        self.assertEqual(self.api("reports/due")["items"], [])
        self.assertEqual(self.call(path + "/decisions", decision)[0], 404)

    def test_migration_keeps_legacy_reports_and_is_repeatable(self):
        r = self.scan({"legacy": "1.0.0"})
        with connect(self.db) as db:
            db.execute("DELETE FROM maintenance WHERE key='release_index_v1'")
            db.execute("DROP TABLE scan_meta")
            db.execute("DROP TABLE locations")
            db.execute(
                "INSERT INTO cache VALUES(?,?,?,?,?,?)",
                (
                    "osv:https://api.osv.dev",
                    "npm",
                    "legacy",
                    "1.0.0",
                    "2026-01-01",
                    json.dumps([{"id": "TEST-1", "aliases": ["CVE-2025-1111"]}]),
                ),
            )
        init_db(self.db)
        init_db(self.db)
        for term in ["legacy", "CVE-2025-1111"]:
            self.assertEqual(
                [x["report"] for x in self.api("reports/search", q=term)["items"]],
                [r["id"]],
            )
        self.assertEqual(self.api("reports/events")["items"], [])

    def test_sbom_distinct_occurrences_and_concurrent_retry(self):
        from concurrent.futures import ThreadPoolExecutor

        doc = {
            "bomFormat": "CycloneDX",
            "specVersion": "1.6",
            "metadata": {"component": {"bom-ref": "root"}},
            "components": [
                {"name": "a", "bom-ref": ref, "purl": "pkg:npm/a@1.0.0"}
                for ref in ("left", "right")
            ],
            "dependencies": [
                {"ref": "root", "dependsOn": ["left", "right"]},
                {"ref": "left", "dependsOn": ["right"]},
            ],
        }
        data = {"product": "P", "release": "1", "sbom": doc}
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: self.api("reports", data), range(2)))
        self.assertEqual(results[0]["id"], results[1]["id"])
        self.assertEqual(len(self.api("reports")), 1)
        output = self.api("reports/" + results[0]["id"] + "/sbom")
        self.assertEqual(
            {c["bom-ref"] for c in output["components"]}, {"left", "right"}
        )
        self.assertEqual(
            {(r["ref"], v) for r in output["dependencies"] for v in r["dependsOn"]},
            {("root", "left"), ("root", "right"), ("left", "right")},
        )

    def test_snippet_choice_and_reopening(self):
        text = "\n".join(f"int name_{n}(int v) {{return v+{n};}}" for n in range(40))
        docs = [
            {
                "name": n,
                "repo": "fixture/" + n,
                "commit": "0" * 40,
                "files": ["ref.cpp"],
                "version": "1",
                "license": "MIT",
            }
            for n in ["A", "B"]
        ]
        index = build(docs, lambda _: text.encode())
        hits = matches("native.cpp", text, index)
        self.assertEqual(len(hits), 2)
        self.assertEqual(hits[0]["region"], hits[1]["region"])
        r = self.scan()
        r["snippets"] = hits
        with connect(self.db) as db:
            db.execute("UPDATE reports SET body=? WHERE id=?", (json.dumps(r), r["id"]))
        url = "reports/" + r["id"]
        for hit in hits:
            self.api(url + "/review", {"id": hit["id"], "decision": "accepted"})
            data = self.api(url)
            chosen = [c for c in data["components"] if c["ecosystem"] == "C/C++"]
            self.assertEqual([c["name"] for c in chosen], [hit["reference"]["name"]])
            self.assertFalse(chosen[0]["exact"])
        self.api(url + "/review", {"id": hits[1]["id"], "decision": "pending"})
        self.assertFalse(
            any(c["ecosystem"] == "C/C++" for c in self.api(url)["components"])
        )


if __name__ == "__main__":
    unittest.main()
