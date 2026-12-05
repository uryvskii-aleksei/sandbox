"""Импорт CycloneDX JSON и координаты пакетов для ведомостей Sift."""

import re
from collections import defaultdict
from urllib.parse import quote, unquote

ECOSYSTEMS = {
    "npm": "npm",
    "nuget": "NuGet",
    "golang": "Go",
    "composer": "Packagist",
    "pypi": "PyPI",
    "maven": "Maven",
    "cargo": "crates.io",
}


def normalized(eco, name):
    return name if eco in ("Go", "Maven") else name.lower()


def purl(c):
    if c.get("purl"):
        return c["purl"]
    kind = next(
        (k for k, v in ECOSYSTEMS.items() if v == c["ecosystem"]),
        c["ecosystem"].lower(),
    )
    name = normalized(c["ecosystem"], c["name"])
    if kind == "maven":
        name = name.replace(":", "/", 1)
    return (
        "pkg:"
        + kind
        + "/"
        + quote(name, safe="/")
        + "@"
        + quote(c["version"], safe=".-")
    )


def field(obj, key, limit=500, default=""):
    value = obj.get(key, default)
    if (
        not isinstance(value, str)
        or len(value) > limit
        or any(ord(ch) < 32 for ch in value)
    ):
        raise ValueError(f"Некорректное поле ведомости: {key}")
    return value


def objects(obj, key, limit=12000):
    values = obj.get(key, [])
    if (
        not isinstance(values, list)
        or len(values) > limit
        or any(not isinstance(v, dict) for v in values)
    ):
        raise ValueError(f"Некорректный список ведомости: {key}")
    return values


def inventory(doc, filename):
    if (
        not isinstance(doc, dict)
        or doc.get("bomFormat") != "CycloneDX"
        or doc.get("specVersion") not in ("1.4", "1.5", "1.6")
    ):
        raise ValueError("Нужна ведомость CycloneDX JSON версии 1.4–1.6.")
    components, refs, warnings = {}, {}, []
    metadata = doc.get("metadata", {})
    root = metadata.get("component", {}) if isinstance(metadata, dict) else None
    if not isinstance(root, dict):
        raise ValueError("Некорректное описание продукта в metadata.")
    root_ref = field(root, "bom-ref", 1500)
    queue = list(reversed(objects(doc, "components")))
    count = 0
    while queue:
        node = queue.pop()
        queue.extend(reversed(objects(node, "components")))
        count += 1
        if count > 12000:
            raise ValueError("Предел ведомости — 12 000 компонентов.")
        name, version = field(node, "name", 300), field(node, "version", 240)
        if not name:
            raise ValueError("У компонента отсутствует имя.")
        url = field(node, "purl", 1500)
        ref = field(node, "bom-ref", 1500)
        eco, exact = "CycloneDX", False
        if url:
            match = re.fullmatch(
                r"pkg:([a-z][a-z0-9.+-]*)/([^?#]+?)(?:@([^@/?#]+))?([?#].*)?", url
            )
            if not match:
                raise ValueError("Некорректный Package URL в ведомости.")
            kind, raw_name, raw_version, qualifiers = match.groups()
            full_name = unquote(raw_name)
            if kind == "maven" and "/" in full_name:
                full_name = full_name.replace("/", ":", 1)
            eco = ECOSYSTEMS.get(kind, kind)
            pv = unquote(raw_version or "")
            exact = bool(
                kind in ECOSYSTEMS
                and pv
                and (not version or version == pv)
                and not qualifiers
                and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._+!-]{0,239}", pv)
            )
            name, version = full_name, version or pv
        if not name or len(name) > 500 or any(ord(ch) < 32 for ch in name + version):
            raise ValueError("Некорректные координаты в ведомости.")
        key = (eco, normalized(eco, name), version, url)
        c = components.setdefault(
            key,
            dict(
                ecosystem=eco,
                name=name,
                version=version or "?",
                exact=exact,
                licenses=[],
                evidence=[],
                status="offline" if exact else "unresolved",
                advisories=[],
            ),
        )
        if url:
            c["purl"] = url
        c.setdefault("sbomNodes", []).append(
            {
                "ref": ref,
                "name": field(node, "name", 300),
                "group": field(node, "group"),
                "version": field(node, "version", 240),
            }
        )
        if ref:
            if ref in refs or ref == root_ref:
                raise ValueError("Повторяющийся bom-ref в ведомости.")
            refs[ref] = c
        for entry in objects(node, "licenses", 100):
            lic = entry.get("license", {})
            if not isinstance(lic, dict):
                raise ValueError("Некорректная лицензия CycloneDX.")
            value = field(entry, "expression") or field(lic, "id") or field(lic, "name")
            if value and value not in c["licenses"]:
                c["licenses"].append(value)
        ev = {"path": filename, "role": "sbom"}
        if ref:
            ev["requested"] = ref
        c["evidence"].append(ev)
    parents = defaultdict(set)
    direct = set()
    incomplete = False
    edges = 0
    graph = defaultdict(set)
    for rel in objects(doc, "dependencies", 24000):
        key = field(rel, "ref", 1500)
        children = rel.get("dependsOn", [])
        if not isinstance(children, list):
            raise ValueError("Ожидался список dependsOn.")
        edges += len(children)
        if edges > 60000:
            raise ValueError("Слишком много связей в ведомости.")
        if key in refs or (root_ref and key == root_ref):
            graph[key]
        for child in children:
            if not isinstance(child, str):
                raise ValueError("Некорректная ссылка dependsOn.")
            if child not in refs or (key not in refs and key != root_ref):
                incomplete = True
            elif key == root_ref and root_ref:
                direct.add(child)
                graph[key].add(child)
            elif key in refs:
                parents[child].add(key)
                graph[key].add(child)
    for ref, c in refs.items():
        if ref in direct:
            c["evidence"].append(dict(path=filename, role="direct"))
        for parent in sorted(parents[ref]):
            item = refs[parent]
            c["evidence"].append(
                dict(
                    path=filename,
                    role="transitive",
                    parent=item["name"] + "@" + item["version"],
                    parentEco=item["ecosystem"],
                )
            )
    if incomplete:
        warnings.append("Часть связей SBOM указывает на отсутствующие компоненты.")
    if any(not c["exact"] for c in components.values()):
        warnings.append(
            "Для части записей SBOM нужны точные и однозначные координаты пакета."
        )
    return dict(
        components=list(components.values()),
        warnings=warnings,
        manifests=1,
        sbomGraph={k: sorted(v) for k, v in graph.items()},
        sbomRoot=root_ref,
    )
