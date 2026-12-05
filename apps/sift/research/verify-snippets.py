"""Повторяемая проверка атрибуции на закреплённых публичных исходниках."""

import argparse
import hashlib
import io
import json
import sys
import tarfile
from collections import Counter
from bisect import bisect_left
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))
from snippets import EXT, TOKEN, inspect


def fetch_fixture(url, digest, cache, offline):
    target = cache / digest
    if target.exists():
        data = target.read_bytes()
    elif offline:
        raise ValueError(f"Нет данных в кэше для {url}")
    else:
        with urlopen(url, timeout=40) as response:
            data = response.read(8 * 1024**2 + 1)
    if len(data) > 8 * 1024**2 or hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Проверьте размер и SHA-256 файла {url}")
    if not target.exists():
        target.write_bytes(data)
    return data


def token_lines(source):
    tokens, starts, ends = [], [], []
    line = 1
    for m in TOKEN.finditer(source):
        word = m[0]
        end = line + word.count("\n")
        if not word.isspace() and not word.startswith(("//", "/*")):
            tokens.append(word)
            starts.append(line)
            ends.append(end)
        line = end
    return tokens, starts, ends


@lru_cache(maxsize=3)
def reference_tokens(url, digest, cache, offline):
    return token_lines(fetch_fixture(url, digest, cache, offline).decode("utf-8-sig"))


def verify_lines(hit, source, cache, offline):
    """Перечитываем исходники и сверяем сами токены и обе пары координат без отпечатков."""
    start = int(hit["region"].rsplit(":", 2)[1])
    size = hit["tokens"]
    tokens, first, last = token_lines(source)
    if first[start] != hit["first"] or last[start + size - 1] != hit["last"]:
        raise ValueError("Диапазон строк отличается от указанного в исходном файле.")
    ref = hit["reference"]
    url = (
        f'https://raw.githubusercontent.com/{ref["repo"]}/{ref["commit"]}/{ref["path"]}'
    )
    other, first, last = reference_tokens(url, ref["sha256"], cache, offline)
    segment = tokens[start : start + size]
    at = bisect_left(first, hit["refFirst"])
    while at < len(other) and first[at] == hit["refFirst"]:
        if other[at : at + size] == segment and last[at + size - 1] == hit["refLast"]:
            return
        at += 1
    raise ValueError(f"Диапазон эталона не подтверждается исходным текстом: {url}")


def evaluate(source, expected, cache, offline):
    # Имя и каталог проекта скрыты. Та же точка поиска используется при создании отчёта.
    hits, limited = inspect({"input.cpp": source})
    longest = hits[0]["tokens"] if hits else 0
    leaders = sorted({h["reference"]["name"] for h in hits if h["tokens"] == longest})
    if not leaders:
        state = "miss" if expected else "clear"
    elif len(leaders) > 1:
        state = "ambiguous"
    else:
        state = "correct" if leaders == [expected] else "unexpected"
    best = hits[0] if hits else None
    if best:
        verify_lines(best, source, cache, offline)
    return {
        "state": state,
        "expected": expected,
        "leaders": leaders,
        "otherCandidates": sorted(
            {h["reference"]["name"] for h in hits} - set(leaders)
        ),
        "tokens": longest,
        "limited": limited,
        "lines": [best["first"], best["last"]] if best else [],
        "reference": best["reference"]["path"] if best else None,
        "referenceLines": [best["refFirst"], best["refLast"]] if best else [],
    }


def run(cache, offline):
    projects = json.loads(Path(__file__).with_name("snippet-cases.json").read_text())
    files, fragments, trees = [], [], []
    for project in projects:
        repo, rev = project["repo"], project["commit"]
        labels = {row["path"]: row["expected"] for row in project["files"]}
        for row in project["files"]:
            url = f'https://raw.githubusercontent.com/{repo}/{rev}/{row["path"]}'
            data = fetch_fixture(url, row["sha256"], cache, offline)
            source = data.decode("utf-8-sig")
            case = {"repo": repo, "file": row["path"]}
            result = evaluate(source, row["expected"], cache, offline)
            if "originLines" in row:
                first, last = row["originLines"]
                case["originLines"] = [first, last]
                if result["state"] == "correct" and not (
                    first <= result["lines"][0] <= result["lines"][1] <= last
                ):
                    result["state"] = "outside-documented-block"
            files.append({**case, **result})
            if row["expected"]:
                lines = source.splitlines(keepends=True)
                first, last = row.get("originLines", [1, len(lines)])
                begin = first - 1 + max(0, (last - first + 1 - 40) // 2)
                excerpt = lines[begin : min(begin + 40, last)]
                fragments.append(
                    {
                        **case,
                        "originalLines": [begin + 1, begin + len(excerpt)],
                        **evaluate("".join(excerpt), row["expected"], cache, offline),
                    }
                )
        if "archiveSha256" in project:
            url = f"https://codeload.github.com/{repo}/tar.gz/{rev}"
            archive = fetch_fixture(url, project["archiveSha256"], cache, offline)
            matched, count = [], 0
            with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as tar:
                for member in tar:
                    path = member.name.partition("/")[2]
                    if not member.isfile() or Path(path).suffix.lower() not in EXT:
                        continue
                    count += 1
                    if member.size > 4 * 1024**2:
                        raise ValueError(f"Файл превышает лимит Sift: {path}")
                    source = tar.extractfile(member).read().decode("utf-8-sig")
                    result = evaluate(source, labels.get(path), cache, offline)
                    if result["leaders"]:
                        matched.append({"file": path, **result})
            trees.append(
                {"repo": repo, "commit": rev, "files": count, "matched": matched}
            )
    return {
        "fileCounts": dict(Counter(f["state"] for f in files)),
        "fragmentCounts": dict(Counter(f["state"] for f in fragments)),
        "files": files,
        "fragments": fragments,
        "trees": trees,
    }


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--cache", type=Path, help="Кэш публичных файлов по SHA-256")
    cli.add_argument("--offline", action="store_true", help="Читать только кэш")
    args = cli.parse_args()
    with TemporaryDirectory() as temp:
        cache = args.cache or Path(temp)
        cache.mkdir(parents=True, exist_ok=True)
        print(json.dumps(run(cache, args.offline), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
