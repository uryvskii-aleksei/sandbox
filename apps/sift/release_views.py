"""Сравнение сохранённых составов и сбор ведомости из нескольких репозиториев."""

from collections import defaultdict
import json
from uuid import NAMESPACE_URL, uuid5

from sbom import normalized
from snippets import with_reviews


def identity(c):
    return c["ecosystem"], normalized(c["ecosystem"], c["name"])


def compare(left, right):
    def grouped(report):
        groups = defaultdict(dict)
        for c in report["components"]:
            key = (
                c["version"],
                c["exact"],
                c.get("purl", "") if not c["exact"] else "",
            )
            groups[identity(c)][key] = c
        return groups

    def evidence(c):
        return sorted({e["path"] for e in c["evidence"]})

    def item(kind, before=None, after=None):
        def side(c):
            return (
                dict(
                    name=c["name"],
                    version=c["version"],
                    licenses=sorted(c["licenses"]),
                    paths=evidence(c),
                )
                if c
                else None
            )

        return dict(
            change=kind,
            ecosystem=(after or before)["ecosystem"],
            before=side(before),
            after=side(after),
        )

    changes = []
    a, b = grouped(left), grouped(right)
    for group in sorted(a.keys() | b.keys()):
        old, new = a[group], b[group]
        for key in sorted(old.keys() & new.keys()):
            if set(old[key]["licenses"]) != set(new[key]["licenses"]):
                changes.append(item("license", old[key], new[key]))
            elif evidence(old[key]) != evidence(new[key]):
                changes.append(item("location", old[key], new[key]))
        removed = [old[k] for k in sorted(old.keys() - new.keys())]
        added = [new[k] for k in sorted(new.keys() - old.keys())]
        if (
            len(added) == len(removed) == 1
            and added[0]["exact"]
            and removed[0]["exact"]
            and set(evidence(added[0])) & set(evidence(removed[0]))
        ):
            changes.append(item("version", removed[0], added[0]))
        else:
            changes.extend(item("removed", c) for c in removed)
            changes.extend(item("added", None, c) for c in added)
    return {"changes": changes, "base": left["id"], "target": right["id"]}


def dependency_paths(report, index, limit=32):
    components = report["components"]
    start = components[index]
    nodes = defaultdict(list)
    for c in components:
        nodes[(c["ecosystem"], c["name"] + "@" + c["version"])].append(c)
    paths, stack, steps = [], [(start, [], None)], 0
    while stack and len(paths) < limit and steps < 4000:
        c, trail, scope = stack.pop()
        steps += 1
        label = c["name"] + "@" + c["version"]
        key = (c["ecosystem"], label)
        chain = [key, *trail]

        def emit(status):
            paths.append({"state": status, "nodes": [x[1] for x in chain]})

        if key in trail:
            emit("cycle")
            continue
        if len(chain) >= 64:
            emit("partial")
            continue
        evidence = [e for e in c["evidence"] if not scope or e["path"] == scope]
        root = any(e["role"] == "direct" for e in evidence)
        if root:
            emit("complete")
        parents = {
            (e.get("parentEco", c["ecosystem"]), e["parent"], e["path"])
            for e in evidence
            if e.get("parent")
        }
        if not root and not parents:
            emit("partial")
        for eco, parent, path in sorted(parents, reverse=True):
            candidates = nodes.get((eco, parent), [])
            if len(candidates) == 1:
                stack.append((candidates[0], chain, path))
            else:
                paths.append(
                    {"state": "partial", "nodes": [parent, *[x[1] for x in chain]]}
                )
    return {"paths": paths[:limit], "limited": bool(stack) or len(paths) > limit}


def release_sources(db, owner, product, release):
    rows = db.execute(
        """SELECT id,repo,revision FROM (
        SELECT m.*, row_number() OVER (PARTITION BY repo ORDER BY r.rowid DESC) AS position
        FROM scan_meta m JOIN reports r USING(id) JOIN owners o USING(id)
        WHERE o.owner=? AND product=? AND release=? AND repo<>''
    ) WHERE position=1 ORDER BY repo""",
        (owner, product, release),
    ).fetchall()
    return [dict(r) for r in rows]


def combined_report(db, owner, selected):
    sources = release_sources(db, owner, selected["product"], selected["release"])
    if not sources:
        raise ValueError("Для общей ведомости укажите репозиторий при сканировании.")
    aggregate = {
        **selected,
        "components": [],
        "warnings": [],
        "manifests": 0,
        "sources": sources,
        "snippets": [],
    }
    aggregate.pop("sbomGraph", None)
    aggregate.pop("sbomRoot", None)
    parts = {}
    stamps = []
    for s in sources:
        raw = db.execute("SELECT body FROM reports WHERE id=?", (s["id"],)).fetchone()[
            0
        ]
        r = with_reviews(json.loads(raw))
        stamps.append(r["createdAt"])
        aggregate["manifests"] += r["manifests"]
        aggregate["warnings"].extend(s["repo"] + " · " + w for w in r["warnings"])
        for c in r["components"]:
            key = (
                *identity(c),
                c["version"],
                c["exact"],
                c.get("purl", "") if not c["exact"] else "",
            )
            if key not in parts:
                parts[key] = {**c, "licenses": [], "evidence": [], "advisories": []}
            target = parts[key]
            target["licenses"] = sorted(set(target["licenses"]) | set(c["licenses"]))
            for e in c["evidence"]:
                target["evidence"].append(
                    {
                        **e,
                        "repository": s["repo"],
                        "revision": s["revision"],
                        "report": s["id"],
                    }
                )
    aggregate["components"] = list(parts.values())
    signature = json.dumps(
        [
            sources,
            [
                (c["ecosystem"], c["name"], c["version"], c["licenses"], c["evidence"])
                for c in parts.values()
            ],
        ],
        sort_keys=True,
        ensure_ascii=False,
    )
    aggregate["id"] = str(uuid5(NAMESPACE_URL, signature))
    aggregate["createdAt"] = max(stamps)
    return aggregate
