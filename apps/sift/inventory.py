"""Инвентаризация по манифестам и файлам разрешения версий."""

import json
import re
from pathlib import PurePosixPath
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

from extra import analyze


NAMES = {
    "composer.lock",
    "requirements.txt",
    "go.mod",
    "package.json",
    "package-lock.json",
    "npm-shrinkwrap.json",
    "yarn.lock",
    "packages.config",
    "packages.lock.json",
    "project.assets.json",
    "directory.packages.props",
    "directory.build.props",
}
SKIP = {"node_modules", "dist", "build", "bin", "out", "vendor", "coverage"}
PACKAGE = re.compile(r"(?:@[a-z0-9._~-]+/)?[a-z0-9_~][a-z0-9._~-]*", re.I)
VERSION = re.compile(r"\d+(?:\.\d+){1,3}(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?")
LOCAL = ("file:", "workspace:", "link:", "portal:", "patch:", "git", "http:", "https:")


def supported(path):
    p = PurePosixPath(path)
    return (
        not p.is_absolute()
        and ".." not in p.parts
        and "\\" not in path
        and all(not part.startswith(".") and part not in SKIP for part in p.parts[:-1])
        and (p.name.lower() in NAMES or p.suffix.lower() == ".csproj")
    )


def xml(text):
    if re.search(r"<!\s*(DOCTYPE|ENTITY)", text, re.I):
        raise ValueError("Объявления DTD не поддерживаются")
    root = ET.fromstring(text)
    for node in root.iter():
        node.tag = node.tag.split("}")[-1]
    return root


def clean_host(address):
    if isinstance(address, str):
        url = urlsplit(address)
        if url.scheme in ("http", "https"):
            return url.hostname
    return None


class Inventory:
    def __init__(self):
        self.items = {}
        self.warnings = []

    def add(
        self,
        eco,
        name,
        version,
        exact,
        path,
        role,
        *,
        license=None,
        registry=None,
        parent=None,
        requested=None,
    ):
        valid = PACKAGE
        if eco in ("Packagist", "Go"):
            valid = re.compile(r"[a-zA-Z0-9._~-]+(?:/[a-zA-Z0-9._~-]+)+")
        if not isinstance(name, str) or not valid.fullmatch(name) or len(name) > 220:
            raise ValueError("Некорректное имя пакета")
        version = str(version or "?").strip()
        if "://" in version:
            version = "внешний источник"
        if requested and "://" in requested:
            requested = "внешний источник"
        if len(version) > 240:
            raise ValueError("Некорректная версия пакета")
        v = version.removeprefix("v") if eco == "Go" else version
        fixed = bool(exact and VERSION.fullmatch(v))
        identity = (eco, name if eco == "Go" else name.lower(), version, fixed)
        c = self.items.setdefault(
            identity,
            dict(
                ecosystem=eco,
                name=name,
                version=version,
                exact=fixed,
                licenses=[],
                evidence=[],
                advisories=[],
                status="offline" if fixed else "unresolved",
            ),
        )
        if isinstance(license, str) and license and license not in c["licenses"]:
            c["licenses"].append(license[:300])
        evidence = dict(path=str(path), role=role)
        for key, value in (
            ("registry", registry),
            ("parent", parent),
            ("requested", requested),
        ):
            if value:
                evidence[key] = value
        if evidence not in c["evidence"]:
            c["evidence"].append(evidence)
        return c


def nearest(path, names, files):
    for directory in path.parents:
        for name in names:
            candidate = directory / name
            if candidate in files:
                return candidate
    return None


def scan(files):
    inv = Inventory()
    data = {}
    for name, content in sorted(files.items()):
        path = PurePosixPath(name)
        if not supported(name):
            continue
        try:
            if path.name.lower() in ("go.mod", "requirements.txt"):
                data[path] = content
            elif path.name == "yarn.lock":
                data[path] = yarn_index(content)
            elif path.suffix.lower() in (".csproj", ".config", ".props"):
                data[path] = xml(content)
            else:
                value = json.loads(content.lstrip("\ufeff"))
                if not isinstance(value, dict):
                    raise ValueError("Ожидался объект JSON")
                data[path] = value
        except (ValueError, ET.ParseError) as exc:
            inv.warnings.append(f"{path} — файл не прочитан ({str(exc)[:140]})")
    for path, content in data.items():
        try:
            analyze(inv, path, content)
        except (ValueError, TypeError, AttributeError, KeyError) as exc:
            inv.warnings.append(f"{path} — некорректная запись ({exc})")
    scan_js(inv, data)
    scan_nuget(inv, data)
    if not data:
        inv.warnings.append("Нет читаемых манифестов или lock-файлов.")
    return dict(
        components=sorted(
            inv.items.values(), key=lambda c: (c["name"].lower(), c["version"])
        ),
        warnings=sorted(set(inv.warnings)),
        manifests=len(data),
    )


GROUPS = ("dependencies", "devDependencies", "peerDependencies", "optionalDependencies")


def deps(obj):
    result = {}
    for group in GROUPS:
        for name, value in obj.get(group, {}).items():
            if isinstance(value, str):
                result[name] = value
    return result


def yarn_index(content):
    """Индекс дескрипторов для текстовых yarn.lock Classic и Berry."""
    by_spec = {}
    current = None
    children = False
    for line in content.splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if not line.startswith(" "):
            if not line.endswith(":"):
                raise ValueError("Некорректная запись yarn.lock")
            current = {"children": {}}
            for spec in line[:-1].strip('"').split(", "):
                by_spec[spec.strip('"')] = current
            children = False
        elif current is not None:
            indent = len(line) - len(line.lstrip())
            stripped = line.strip()
            if indent == 2:
                children = stripped in ("dependencies:", "optionalDependencies:")
                match = re.fullmatch(
                    r'(version|resolved|resolution)(?::\s*|\s+)"?([^"]+?)"?', stripped
                )
                if match:
                    current[match[1]] = match[2]
            elif indent == 4 and children:
                match = re.fullmatch(
                    r'"?([^"\s:]+)"?(?::\s*|\s+)"?([^"]+?)"?', stripped
                )
                if match:
                    current["children"][match[1]] = match[2]
    if not by_spec and content.strip() and "yarn lockfile v1" not in content:
        raise ValueError("Неизвестный формат yarn.lock")
    return by_spec


def npm_target(name, spec):
    if spec.startswith("npm:"):
        alias, separator, version = spec[4:].rpartition("@")
        if separator and PACKAGE.fullmatch(alias):
            return alias, version
        return name, spec[4:]
    return name, spec


def yarn_walk(inv, manifest, direct, lock, index, local):
    queue = [(name, spec, None) for name, spec in direct.items()]
    expanded = set()
    while queue:
        name, spec, parent = queue.pop()
        if spec.startswith(LOCAL) or name in local:
            continue
        target, requested = npm_target(name, spec)
        entry = index.get(f"{name}@{spec}") or index.get(f"{name}@npm:{spec}")
        role = "transitive" if parent else "direct"
        if not entry or "version" not in entry:
            inv.add(
                "npm",
                target,
                requested,
                True,
                manifest if not parent else lock,
                role,
                parent=parent,
                requested=requested,
            )
            if lock:
                inv.warnings.append(f"{lock} — нет записи для {name}@{spec}")
            continue
        locator = entry.get("resolution", "")
        if locator and "@npm:" not in locator:
            inv.warnings.append(f"{lock} — нестандартный источник пакета {name}")
            continue
        version = entry["version"]
        inv.add(
            "npm",
            target,
            version,
            True,
            lock,
            role,
            parent=parent,
            registry=clean_host(entry.get("resolved")),
            requested=spec,
        )
        if not parent:
            inv.add("npm", target, version, True, manifest, role, requested=spec)
        key = (target, version, id(entry))
        if key not in expanded:
            expanded.add(key)
            queue.extend(
                (n, v, f"{target}@{version}") for n, v in entry["children"].items()
            )


def npm_entries(lock):
    packages = lock.get("packages")
    if isinstance(packages, dict):
        return packages
    if lock.get("lockfileVersion") != 1:
        raise ValueError("Неизвестный формат package-lock")
    result = {}
    queue = [("", lock.get("dependencies", {}))]
    while queue:
        prefix, children = queue.pop()
        for name, entry in children.items():
            location = f"{prefix}node_modules/{name}"
            result[location] = entry
            queue.append((location + "/", entry.get("dependencies", {})))
    return result


def scan_js(inv, data):
    manifests = {p: o for p, o in data.items() if p.name == "package.json"}
    local = {o["name"] for o in manifests.values() if isinstance(o.get("name"), str)}
    locks = {}
    for path, obj in data.items():
        if path.name not in ("package-lock.json", "npm-shrinkwrap.json"):
            continue
        if (
            path.name == "package-lock.json"
            and path.with_name("npm-shrinkwrap.json") in data
        ):
            continue
        try:
            locks[path] = npm_entries(obj)
        except (ValueError, TypeError, AttributeError) as exc:
            inv.warnings.append(f"{path} — {exc}")
    direct_locations = {p: set() for p in locks}
    used_yarn = set()
    for path, obj in manifests.items():
        lock = nearest(
            path, ("npm-shrinkwrap.json", "package-lock.json", "yarn.lock"), data
        )
        try:
            direct = deps(obj)
            if lock not in locks:
                index = data.get(lock, {}) if lock and lock.name == "yarn.lock" else {}
                if index:
                    used_yarn.add(lock)
                yarn_walk(inv, path, direct, lock, index, local)
                continue
            entries = locks[lock]
            sub = path.parent.relative_to(lock.parent)
            lock_manifest = entries.get("" if str(sub) == "." else str(sub))
            for name, spec in direct.items():
                if spec.startswith(LOCAL) or name in local:
                    continue
                target, requested = npm_target(name, spec)
                match = None
                if lock_manifest is None or deps(lock_manifest).get(name) == spec:
                    for directory in (sub, *sub.parents):
                        location = str(directory / "node_modules" / name)
                        if location in entries:
                            match = entries[location]
                            direct_locations[lock].add(location)
                            break
                if match and match.get("link"):
                    continue
                if match:
                    inv.add(
                        "npm",
                        match.get("name", target),
                        match.get("version"),
                        True,
                        path,
                        "direct",
                        requested=spec,
                    )
                else:
                    inv.warnings.append(
                        f"{path} — {name}@{spec} не подтверждён в {lock}"
                    )
                    inv.add(
                        "npm", target, requested, True, path, "direct", requested=spec
                    )
        except (ValueError, TypeError, AttributeError, KeyError) as exc:
            inv.warnings.append(f"{path} — некорректный манифест ({exc})")
    for path, entries in locks.items():
        try:
            for location, entry in entries.items():
                if "node_modules/" not in location or entry.get("link"):
                    continue
                name = entry.get("name") or location.rsplit("node_modules/", 1)[-1]
                if name in local:
                    continue
                role = "direct" if location in direct_locations[path] else "transitive"
                if not manifests:
                    role = (
                        "direct"
                        if location == f"node_modules/{name}"
                        and name in deps(entries.get("", {}))
                        else "locked"
                    )
                inv.add(
                    "npm",
                    name,
                    entry.get("version"),
                    True,
                    path,
                    role,
                    license=entry.get("license"),
                    registry=clean_host(entry.get("resolved")),
                )
        except (ValueError, TypeError, AttributeError) as exc:
            inv.warnings.append(f"{path} — некорректная запись ({exc})")
    for path in data:
        if path.name == "yarn.lock" and path not in used_yarn:
            inv.warnings.append(
                f"{path} — для обхода Yarn нужен соответствующий package.json"
            )


def ref_version(node):
    return (
        node.get("VersionOverride")
        or node.findtext("VersionOverride")
        or node.get("Version")
        or node.findtext("Version")
        or ""
    ).strip()


def scan_nuget(inv, data):
    indexed = {str(p).lower(): p for p in data}
    locks = {}
    for path, obj in data.items():
        name = path.name.lower()
        try:
            if name == "packages.config":
                for pkg in obj.iter("package"):
                    inv.add(
                        "NuGet", pkg.get("id"), pkg.get("version"), True, path, "locked"
                    )
            if name not in ("packages.lock.json", "project.assets.json"):
                continue
            folder = path.parent
            direct = {}
            if name == "project.assets.json":
                if folder.name == "obj":
                    folder = folder.parent
                if str(folder / "packages.lock.json").lower() in indexed:
                    continue
                frameworks = obj.get("project", {}).get("frameworks", {})
                declared = {
                    n.lower()
                    for f in frameworks.values()
                    for n in f.get("dependencies", {})
                }
                for ident, item in obj["libraries"].items():
                    if item.get("type") == "package":
                        pkg, version = ident.rsplit("/", 1)
                        is_direct = pkg.lower() in declared
                        inv.add(
                            "NuGet",
                            pkg,
                            version,
                            True,
                            path,
                            "direct" if is_direct else "transitive",
                        )
                        if is_direct:
                            direct.setdefault(pkg.lower(), set()).add(version)
            else:
                for framework in obj["dependencies"].values():
                    for pkg, item in framework.items():
                        kind = item.get("type", "").lower()
                        if kind == "project":
                            continue
                        version = item["resolved"]
                        role = "direct" if kind == "direct" else "transitive"
                        inv.add("NuGet", pkg, version, True, path, role)
                        if role == "direct":
                            direct.setdefault(pkg.lower(), set()).add(version)
            locks.setdefault(folder, []).append(direct)
        except (ValueError, TypeError, AttributeError, KeyError) as exc:
            inv.warnings.append(f"{path} — некорректная запись NuGet ({exc})")
    for path, project in data.items():
        if path.suffix.lower() != ".csproj":
            continue
        props = {}
        central = {}
        for filename in ("directory.build.props", "directory.packages.props"):
            found = next(
                (
                    indexed[str(d / filename).lower()]
                    for d in path.parents
                    if str(d / filename).lower() in indexed
                ),
                None,
            )
            if found:
                root = data[found]
                for group in root.iter("PropertyGroup"):
                    props.update({n.tag: (n.text or "").strip() for n in group})
                for n in root.iter("PackageVersion"):
                    central[(n.get("Include") or n.get("Update") or "").lower()] = (
                        ref_version(n),
                        found,
                    )
        for group in project.iter("PropertyGroup"):
            props.update({n.tag: (n.text or "").strip() for n in group})
        for n in project.iter("PackageReference"):
            name = n.get("Include")
            if not name:
                continue
            requested, origin = central.get(name.lower(), ("", None))
            if ref_version(n):
                requested, origin = ref_version(n), None
            requested = re.sub(
                r"\$\(([^)]+)\)", lambda m: props.get(m[1], m[0]), requested
            )
            resolved = {
                v
                for lock in locks.get(path.parent, [])
                for v in lock.get(name.lower(), ())
            }
            pinned = re.fullmatch(r"\[([^\[\],]+)\]", requested)
            versions = resolved or {pinned[1] if pinned else requested}
            try:
                for version in versions:
                    for source in (path, origin):
                        if source:
                            inv.add(
                                "NuGet",
                                name,
                                version,
                                bool(resolved or pinned),
                                source,
                                "direct",
                                requested=requested,
                            )
            except ValueError as exc:
                inv.warnings.append(f"{path} — {exc}")
