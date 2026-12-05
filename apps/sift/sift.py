"""Локальный сервис и командная строка Sift."""

import argparse
import hashlib
import json
import os
import sys
import sqlite3
import time
from policy import apply, failed, rules
from sbom import inventory as import_sbom, normalized, purl
from release_store import index_report
from contextlib import closing
from pathlib import Path
from urllib.parse import quote
from uuid import uuid4
from xml.etree.ElementTree import ParseError

from snippets import EXT, inspect
from catalog import connect, enrich, import_bdu, init_db, now
from inventory import SKIP, scan, supported

WEB = Path(__file__).resolve().parent / "web"
MAX_BYTES = 32 * 1024 * 1024
MAX_FILES = 3000


def compact(doc):
    return json.dumps(doc, ensure_ascii=False, separators=(",", ":"))


def summary(report):
    items = report["components"]
    return {
        **{
            k: report[k] for k in ("id", "product", "release", "createdAt", "manifests")
        },
        "count": len(items),
        "findings": len({a["id"] for c in items for a in c["advisories"]}),
        "checked": sum(c["status"] in ("checked", "cached") for c in items),
        "ecosystems": sorted({c["ecosystem"] for c in items}),
    }


def make_report(data, path, owner="local", defer=False):
    for key in ("product", "release"):
        if not isinstance(data.get(key), str) or not 0 < len(data[key].strip()) <= 140:
            raise ValueError(
                "Укажите название и версию продукта длиной до 140 символов."
            )
    cpp = data.get("cpp", {})
    if not isinstance(cpp, dict) or len(cpp) > 150:
        raise ValueError("Для поиска фрагментов выберите до 150 файлов C/C++.")
    size = 0
    for name, contents in cpp.items():
        p = Path(name)
        if (
            p.suffix.lower() not in EXT
            or p.is_absolute()
            or ".." in p.parts
            or len(name) > 1024
            or not isinstance(contents, str)
        ):
            raise ValueError("Некорректный исходный файл C/C++.")
        size += len(contents.encode())
    if size > 4 * 1024 * 1024:
        raise ValueError("За один раз можно проверить до 4 МиБ кода C/C++.")
    files = data.get("files", {})
    if (
        not isinstance(files, dict)
        or len(files) > MAX_FILES
        or (not files and not cpp and "sbom" not in data)
    ):
        raise ValueError(f"Выберите от 1 до {MAX_FILES} манифестов.")
    manifest_bytes = 0
    for filename, content in files.items():
        if (
            not isinstance(filename, str)
            or not supported(filename)
            or len(filename) > 1024
            or not isinstance(content, str)
        ):
            raise ValueError("В запросе есть неподдерживаемый файл.")
        manifest_bytes += len(content.encode())
    if manifest_bytes > MAX_BYTES:
        raise ValueError("Превышен предел 32 МиБ манифестов.")
    online = data.get("online", False)
    if not isinstance(online, bool):
        raise ValueError("Неизвестный режим проверки.")
    denied = data.get("denied", [])
    if (
        not isinstance(denied, list)
        or len(denied) > 200
        or any(not isinstance(v, str) or len(v) > 140 for v in denied)
    ):
        raise ValueError("Проверьте список лицензий.")
    import_key = ""
    if "sbom" in data:
        if cpp or files:
            raise ValueError("Импортируйте ведомость отдельно от исходных файлов.")
        filename = data.get("filename", "bom.cdx.json")
        if not isinstance(filename, str) or not 0 < len(filename) <= 240:
            raise ValueError("Некорректное имя ведомости.")
        if len(compact(data["sbom"]).encode()) > MAX_BYTES:
            raise ValueError("Предел SBOM — 32 МиБ.")
        report = import_sbom(data["sbom"], filename)
        import_key = hashlib.sha256(
            json.dumps(
                [
                    data["sbom"],
                    filename,
                    data.get("repository"),
                    data.get("revision"),
                    online,
                    denied,
                    data.get("rules"),
                ],
                sort_keys=True,
            ).encode()
        ).hexdigest()
    else:
        report = scan(files)
    report["snippets"], cut = inspect(cpp)
    report["cppFiles"] = len(cpp)
    if cpp and not files:
        report["warnings"] = []
    if cut:
        report["warnings"].append(
            "Отображены самые длинные совпадения, до 40 на файл и 400 за сканирование."
        )
    if not report["manifests"] and not cpp:
        raise ValueError(" ".join(report["warnings"][:3]))
    if len(report["components"]) > 12000:
        raise ValueError("Выберите часть проекта, содержащую до 12 000 компонентов.")
    for key in ("repository", "revision"):
        val = data.get(key, "")
        if not isinstance(val, str) or len(val) > 240:
            raise ValueError("Проверьте имя репозитория и ревизию.")
        report[key] = val.strip()
    if "rules" in data:
        if denied:
            raise ValueError("Выберите файл правил или список запретов.")
        report["rules"] = rules(data["rules"])
        denied = report["rules"]["deny"]
    report["denied"] = sorted(set(denied))
    immediate = online and (not defer or len(report["components"]) <= 8)
    enrich(report, path, immediate)
    apply(report)
    report.update(
        id=str(uuid4()),
        product=data["product"].strip(),
        release=data["release"].strip(),
        createdAt=now(),
        online=online,
    )
    with closing(connect(path)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        if owner == "local":
            local_account = db.execute(
                "SELECT value FROM maintenance WHERE key='local_cli_owner'"
            ).fetchone()
            if local_account:
                owner = local_account[0]
        if import_key:
            previous = db.execute(
                """SELECT body FROM scan_meta JOIN owners USING(id) JOIN reports USING(id)
                WHERE owner=? AND product=? AND release=? AND import_key=?""",
                (owner, report["product"], report["release"], import_key),
            ).fetchone()
            if previous:
                return json.loads(previous[0])
        index_report(db, report, import_key)
        db.executemany(
            "INSERT OR IGNORE INTO report_parts VALUES(?,?,?,?)",
            (
                (
                    report["id"],
                    c["ecosystem"],
                    normalized(c["ecosystem"], c["name"]),
                    c["version"],
                )
                for c in report["components"]
                if c["exact"]
            ),
        )
        if online:
            db.executemany(
                "INSERT OR IGNORE INTO watch(eco,name,version,due) VALUES(?,?,?,?)",
                (
                    (
                        c["ecosystem"],
                        c["name"],
                        c["version"],
                        int(time.time()) + 86400 if c["status"] == "checked" else 0,
                    )
                    for c in report["components"]
                    if c["exact"]
                ),
            )
        db.execute("INSERT INTO owners VALUES(?,?)", (report["id"], owner))
        db.execute(
            "INSERT INTO reports VALUES(?,?,?)",
            (report["id"], compact(summary(report)), compact(report)),
        )
    return report


def bom(report):
    components = []
    findings = {}
    refs = {}
    edges = {}
    imported = "sbomGraph" in report
    reserved_refs = {
        n["ref"] for c in report["components"] for n in c.get("sbomNodes", [])
    }
    serial = report["id"]
    root_ref = report.get("sbomRoot") or "sift-product-" + serial
    while root_ref in reserved_refs:
        root_ref += "-"
    for i, c in enumerate(report["components"]):
        ref = purl(c) if c["exact"] else f"sift-declaration-{i}"
        refs.setdefault((c["ecosystem"], c["name"] + "@" + c["version"]), set()).add(
            ref
        )
        props = [
            {"name": "sift:verification", "value": c["status"]},
            {"name": "sift:ecosystem", "value": c["ecosystem"]},
        ]
        if not c["exact"]:
            props.append({"name": "sift:requested", "value": c["version"]})
        item = {
            "type": "library",
            "bom-ref": ref,
            "name": c["name"],
            "properties": props,
            "evidence": {
                "occurrences": [
                    {"location": p}
                    for p in sorted(
                        {
                            (
                                e["repository"] + "@" + e["revision"] + "/"
                                if "repository" in e
                                else ""
                            )
                            + e["path"]
                            for e in c["evidence"]
                        }
                    )
                ]
            },
        }
        if c["exact"]:
            item.update(version=c["version"], purl=ref)
        if not c["exact"] and c.get("purl"):
            item["purl"] = c["purl"]
        if c["licenses"]:
            item["licenses"] = [{"license": {"name": lic}} for lic in c["licenses"]]
        if imported:
            emitted = []
            for j, node in enumerate(c["sbomNodes"]):
                alias = node["ref"] or f"sift-{serial}-{i}-{j}"
                while not node["ref"] and alias in reserved_refs:
                    alias += "-"
                emitted.append(alias)
                copy = {**item, "bom-ref": alias, "name": node["name"]}
                for field in ("group", "version"):
                    if node[field]:
                        copy[field] = node[field]
                components.append(copy)
        else:
            emitted = [ref]
            components.append(item)
        for a in c["advisories"]:
            record = findings.setdefault(
                a["id"],
                {
                    "id": a["id"],
                    "source": {
                        "name": "OSV",
                        "url": "https://osv.dev/vulnerability/"
                        + quote(a["id"], safe=""),
                    },
                    "affects": [],
                },
            )
            record["affects"].extend({"ref": r} for r in emitted)
    if imported:
        edges = report["sbomGraph"]
    for c, item in [] if imported else zip(report["components"], components):
        ref = item["bom-ref"]
        for e in c["evidence"]:
            if e["role"] == "direct":
                edges.setdefault(root_ref, set()).add(ref)
            if e.get("parent"):
                parents = refs.get(
                    (e.get("parentEco", c["ecosystem"]), e["parent"]), set()
                )
                if len(parents) == 1:
                    edges.setdefault(next(iter(parents)), set()).add(ref)
    return {
        "dependencies": [
            {"ref": k, "dependsOn": sorted(v)} for k, v in sorted(edges.items())
        ],
        "bomFormat": "CycloneDX",
        "specVersion": "1.6",
        "version": 1,
        "serialNumber": "urn:uuid:" + report["id"],
        "metadata": {
            "timestamp": report["createdAt"],
            "component": {
                "type": "application",
                "bom-ref": root_ref,
                "name": report["product"],
                "version": report["release"],
            },
        },
        "components": components,
        "vulnerabilities": list(findings.values()),
    }


def example():
    files = {
        "store/package.json": compact({"dependencies": {"lodash": "^4.17.20"}}),
        "store/package-lock.json": compact(
            {
                "lockfileVersion": 3,
                "packages": {
                    "": {"dependencies": {"lodash": "^4.17.20"}},
                    "node_modules/lodash": {
                        "version": "4.17.20",
                        "license": "MIT",
                        "resolved": "https://registry.npmjs.org/lodash/-/lodash-4.17.20.tgz",
                    },
                },
            }
        ),
        "api/Orders.csproj": '<Project><ItemGroup><PackageReference Include="Newtonsoft.Json" Version="13.0.3"/></ItemGroup></Project>',
        "api/packages.lock.json": compact(
            {
                "dependencies": {
                    "net8.0": {
                        "Newtonsoft.Json": {"type": "Direct", "resolved": "13.0.3"}
                    }
                }
            }
        ),
    }
    return {
        **scan(files),
        "product": "Витрина",
        "release": "1.4.0",
        "id": "example",
        "online": False,
        "createdAt": None,
    }


def directory_files(folder, include_cpp=False):
    if not folder.is_dir():
        raise ValueError("Каталог проекта не найден.")
    result = {}
    cpp = {}
    used = 0

    def fail(error):
        raise error

    excluded = SKIP - {"vendor"} if include_cpp else SKIP
    for current, dirs, names in os.walk(folder, onerror=fail):
        dirs[:] = [d for d in dirs if not d.startswith(".") and d not in excluded]
        for name in names:
            path = Path(current) / name
            relative = path.relative_to(folder).as_posix()
            if (
                (supported(relative) or (include_cpp and path.suffix.lower() in EXT))
                and not path.is_symlink()
                and path.is_file()
            ):
                used += path.stat().st_size
                if used > MAX_BYTES or len(result) >= MAX_FILES:
                    raise ValueError(
                        "Выберите меньший каталог. Предел — 32 МиБ и 3000 файлов."
                    )
                target = cpp if path.suffix.lower() in EXT else result
                with path.open(encoding="utf-8-sig", newline="") as stream:
                    target[relative] = stream.read()
    return result, cpp


def main():
    parser = argparse.ArgumentParser(
        description="Sift — состав и уязвимости OSS-компонентов"
    )
    parser.add_argument(
        "--db",
        default=os.getenv("SIFT_DB", str(Path.home() / ".sift" / "sift.sqlite3")),
    )
    sub = parser.add_subparsers(dest="command", required=True)
    serve = sub.add_parser("serve")
    serve.add_argument("--port", type=int, default=8765)
    cli = sub.add_parser("scan")
    cli.add_argument("directory", type=Path)
    cli.add_argument("--product", required=True)
    cli.add_argument("--release", required=True)
    cli.add_argument("--online", action="store_true")
    cli.add_argument("--policy", type=Path, help="Версионируемые правила в JSON")
    cli.add_argument(
        "--check",
        action="store_true",
        help="Завершить с кодом 3 при нарушении политики",
    )
    cli.add_argument("--format", choices=("sift", "cyclonedx"), default="sift")
    bdu = sub.add_parser("import-bdu")
    bdu.add_argument("xml", type=Path)
    cli.add_argument("--cpp", action="store_true")
    cli.add_argument("--repository", default="")
    cli.add_argument("--revision", default="")
    cli.add_argument("--deny", action="append", default=[])
    sub.add_parser("refresh")
    sub.add_parser("sync-bdu")
    args = parser.parse_args()
    init_db(args.db)
    if args.command == "serve":
        from service import serve_local

        serve_local(args.db, args.port)
    elif args.command == "refresh":
        from updates import refresh

        print(compact(refresh(args.db)))
    elif args.command == "sync-bdu":
        from updates import sync_bdu

        print(sync_bdu(args.db))
    elif args.command == "import-bdu":
        print(f"Связей CVE и БДУ: {import_bdu(args.db, args.xml)}")
    else:
        options = {}
        if args.policy:
            if args.policy.stat().st_size > 65536:
                raise ValueError("Файл правил слишком велик.")
            options["rules"] = json.loads(args.policy.read_text(encoding="utf-8-sig"))
        if args.directory.is_file():
            if args.directory.stat().st_size > MAX_BYTES:
                raise ValueError("Предел SBOM — 32 МиБ.")
            options.update(
                sbom=json.loads(args.directory.read_text(encoding="utf-8-sig")),
                filename=args.directory.name,
            )
            files, cpp = {}, {}
        else:
            files, cpp = directory_files(args.directory, args.cpp)
        report = make_report(
            dict(
                **options,
                files=files,
                cpp=cpp,
                product=args.product,
                release=args.release,
                online=args.online,
                denied=args.deny,
                repository=args.repository,
                revision=args.revision,
            ),
            args.db,
        )
        print(
            json.dumps(
                bom(report) if args.format == "cyclonedx" else report,
                ensure_ascii=False,
                indent=2,
            )
        )
        if args.check and failed(report):
            for c in failed(report):
                evidence = c["policyEvidence"]
                applied = ", ".join(evidence["matched"]) or "неизвестная лицензия"
                print(
                    f"{evidence['revision'] or 'CLI'} · {applied} · {c['name']}@{c['version']} · {c['policy']} · {', '.join(c['licenses']) or '?'} · {c['evidence'][0]['path']}",
                    file=sys.stderr,
                )
            raise SystemExit(3)


if __name__ == "__main__":
    try:
        main()
    except (OSError, sqlite3.Error, ValueError, ParseError) as exc:
        sys.exit(str(exc))
