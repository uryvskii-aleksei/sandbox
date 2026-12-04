"""Инвентаризация PHP, Python и Go по переносимым файлам проекта."""

import re


def analyze(inv, path, content):
    name = path.name.lower()
    if name == "composer.lock":
        for group in ("packages", "packages-dev"):
            for p in content.get(group, []):
                licenses = p.get("license") or []
                expression = (
                    " OR ".join(licenses) if isinstance(licenses, list) else None
                )
                inv.add(
                    "Packagist",
                    p["name"],
                    p["version"].removeprefix("v"),
                    True,
                    path,
                    "locked",
                    license=expression,
                )
    elif name == "requirements.txt":
        for line in content.splitlines():
            line = line.partition("#")[0].strip()
            if not line:
                continue
            match = re.fullmatch(
                r"([\w.-]+)(?:\[[\w., -]+\])?\s*([<>=~!].*?)?(?:\s*;\s*(.+))?", line
            )
            if not match or line.startswith("-"):
                inv.warnings.append(
                    f"{path} — пропущена директива, ссылка или составная строка pip"
                )
                continue
            pkg, spec, marker = match.groups()
            spec = spec or "*"
            pinned = re.fullmatch(r"==\s*([\w.+!-]+)", spec)
            inv.add(
                "PyPI",
                re.sub(r"[-_.]+", "-", pkg).lower(),
                pinned[1] if pinned else spec,
                bool(pinned),
                path,
                "declared",
                requested=line,
            )
    elif name == "go.mod":
        group = ""
        entries = []
        replacements = {}
        for line in content.splitlines():
            line = line.strip()
            rule, _, rest = line.partition(" ")
            if rest.strip() == "(":
                group = rule
                continue
            if line == ")":
                group = ""
                continue
            action = group or rule
            args = (line if group else rest).partition("//")[0].split()
            if action == "replace" and "=>" in args:
                i = args.index("=>")
                replacements[tuple(args[:i])] = args[i + 1 :]
            if action == "require" and len(args) == 2:
                entries.append(
                    (*args, "transitive" if "// indirect" in line else "direct")
                )
        for pkg, version, role in entries:
            swap = replacements.get((pkg, version), replacements.get((pkg,)))
            if swap is not None:
                if len(swap) != 2:
                    inv.warnings.append(f"{path} — {pkg} заменён локальным каталогом")
                    continue
                pkg, version = swap
            inv.add("Go", pkg, version, True, path, role)
