"""Локальный сервис и командная строка Sift."""

import argparse
import json
import os
import sys
import sqlite3
import time
from policy import apply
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
    if not isinstance(files, dict) or len(files) > MAX_FILES or (not files and not cpp):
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
        if owner == "local":
            local_account = db.execute(
                "SELECT value FROM maintenance WHERE key='local_cli_owner'"
            ).fetchone()
            if local_account:
                owner = local_account[0]
        db.executemany(
            "INSERT OR IGNORE INTO report_parts VALUES(?,?,?,?)",
            (
                (
                    report["id"],
                    c["ecosystem"],
                    c["name"] if c["ecosystem"] == "Go" else c["name"].lower(),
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


def purl(c):
    return (
        "pkg:"
        + {"Go": "golang", "Packagist": "composer", "PyPI": "pypi"}.get(
            c["ecosystem"], c["ecosystem"].lower()
        )
        + "/"
        + quote(c["name"] if c["ecosystem"] == "Go" else c["name"].lower(), safe="/")
        + "@"
        + quote(c["version"], safe=".-")
    )


def bom(report):
    components = []
    findings = {}
    for i, c in enumerate(report["components"]):
        ref = purl(c) if c["exact"] else f"sift-declaration-{i}"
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
                    {"location": p} for p in sorted({e["path"] for e in c["evidence"]})
                ]
            },
        }
        if c["exact"]:
            item.update(version=c["version"], purl=ref)
        if c["licenses"]:
            item["licenses"] = [{"license": {"name": lic}} for lic in c["licenses"]]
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
            record["affects"].append({"ref": ref})
    return {
        "bomFormat": "CycloneDX",
        "specVersion": "1.6",
        "version": 1,
        "serialNumber": "urn:uuid:" + report["id"],
        "metadata": {
            "timestamp": report["createdAt"],
            "component": {
                "type": "application",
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
                target[relative] = path.read_text(encoding="utf-8-sig")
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
        files, cpp = directory_files(args.directory, args.cpp)
        report = make_report(
            dict(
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


if __name__ == "__main__":
    try:
        main()
    except (OSError, sqlite3.Error, ValueError, ParseError) as exc:
        sys.exit(str(exc))
