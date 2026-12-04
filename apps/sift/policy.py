"""Проверка выражений SPDX по списку, который задал владелец проверки."""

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


def apply(report):
    denied = set(report.get("denied", []))
    for c in report["components"]:
        values = c["licenses"]
        c["policy"] = evaluate(values[0], denied) if len(values) == 1 else "review"
