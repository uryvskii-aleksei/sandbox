"""Проверка выражений SPDX по списку, который задал владелец проверки."""

import hashlib
import json
import re


def evaluate(expression, denied):
    tokens = re.findall(r"[A-Za-z0-9.+:-]+|[()]|\S", expression)
    pos = 0

    def take(s):
        nonlocal pos
        if pos < len(tokens) and tokens[pos] == s:
            pos += 1
            return True
        return False

    def atom():
        nonlocal pos
        if take("("):
            state = either()
            if not take(")"):
                raise ValueError()
            return state
        if pos >= len(tokens) or not re.fullmatch(
            r"[a-z0-9][a-z0-9.+:-]*", tokens[pos], re.I
        ):
            raise ValueError()
        name = tokens[pos]
        pos += 1
        if take("WITH"):
            if pos >= len(tokens) or not re.fullmatch(r"[a-zA-Z0-9.-]+", tokens[pos]):
                raise ValueError()
            full = name + " WITH " + tokens[pos]
            pos += 1
            if full in denied:
                return "blocked"
            if name in denied:
                return "review"
        if name in denied:
            return "blocked"
        if name.upper() in ("NOASSERTION", "NONE", "UNKNOWN") or name.startswith(
            "LicenseRef-"
        ):
            return "review"
        return "clear"

    def both():
        values = [atom()]
        while take("AND"):
            values.append(atom())
        return next((s for s in ("blocked", "review") if s in values), "clear")

    def either():
        values = [both()]
        while take("OR"):
            values.append(both())
        return next((s for s in ("clear", "review") if s in values), "blocked")

    try:
        result = either()
        return result if pos == len(tokens) else "review"
    except (ValueError, RecursionError):
        return "review"


def rules(doc):
    if not isinstance(doc, dict) or set(doc) - {"revision", "deny", "unknown"}:
        raise ValueError("Проверьте поля файла правил: revision, deny, unknown.")
    revision, denied, unknown = (
        doc.get("revision"),
        doc.get("deny"),
        doc.get("unknown", "allow"),
    )
    if not isinstance(revision, str) or not 0 < len(revision.strip()) <= 140:
        raise ValueError("Укажите редакцию политики в revision.")
    if (
        not isinstance(denied, list)
        or len(denied) > 200
        or any(not isinstance(x, str) or not 0 < len(x) <= 140 for x in denied)
    ):
        raise ValueError("Укажите список SPDX-идентификаторов в deny.")
    if unknown not in ("allow", "fail"):
        raise ValueError("Для unknown допустимы allow и fail.")
    clean = {
        "revision": revision.strip(),
        "deny": sorted(set(denied)),
        "unknown": unknown,
    }
    clean["sha256"] = hashlib.sha256(
        json.dumps(clean, sort_keys=True).encode()
    ).hexdigest()
    return clean


def failed(report):
    unknown = report.get("rules", {}).get("unknown", "allow")
    return [
        c
        for c in report["components"]
        if c["policy"] == "blocked" or (unknown == "fail" and c["policy"] == "review")
    ]


def apply(report):
    denied = set(report.get("denied", []))
    for c in report["components"]:
        values = c["licenses"]
        c["policy"] = evaluate(values[0], denied) if len(values) == 1 else "review"
        c["policyEvidence"] = {
            "expression": values,
            "matched": sorted(
                d
                for d in denied
                if any(
                    re.search(
                        r"(?<![A-Za-z0-9.+:-])" + re.escape(d) + r"(?![A-Za-z0-9.+:-])",
                        v,
                    )
                    for v in values
                )
            ),
            "revision": report.get("rules", {}).get("revision", ""),
        }
