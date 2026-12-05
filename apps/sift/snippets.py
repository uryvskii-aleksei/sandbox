"""Поиск непрерывных совпадений C/C++ по отпечаткам токенов."""

import gzip
import hashlib
import json
import re
from collections import defaultdict, deque
from functools import lru_cache
from pathlib import Path
from urllib.request import urlopen

CATALOG = Path(__file__).resolve().parent / "corpus"
EXT = {".c", ".cc", ".cpp", ".cxx", ".h", ".hh", ".hpp", ".hxx", ".inl", ".ipp"}
GRAM = 16
WINDOW = 9
MIN_TOKENS = 48
TOKEN = re.compile(
    r'//[^\n]*|/\*.*?(?:\*/|\Z)|"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|\s+|[A-Za-z_]\w*|\d+(?:\.\d+)?|\S',
    re.DOTALL,
)


# Числа и синтаксис языка сами по себе не указывают происхождение реализации.
KEYWORDS = frozenset(
    """
    alignas alignof and and_eq asm auto bitand bitor bool break case catch char
    char8_t char16_t char32_t class compl concept const consteval constexpr constinit
    const_cast continue co_await co_return co_yield decltype default delete do double
    dynamic_cast else enum explicit export extern false float for friend goto if
    inline int long mutable namespace new noexcept not not_eq nullptr operator or
    or_eq private protected public register reinterpret_cast requires return short
    signed sizeof static static_assert static_cast struct switch template this
    thread_local throw true try typedef typeid typename union unsigned using virtual
    void volatile wchar_t while xor xor_eq _Alignas _Alignof _Atomic _BitInt _Bool
    _Complex _Decimal128 _Decimal32 _Decimal64 _Generic _Imaginary _Noreturn
    _Static_assert _Thread_local NULL
""".split()
)


def fingerprints(source):
    line = 1
    gram = deque(maxlen=GRAM)
    window = deque()
    last = -1
    idx = -1
    last_identifier = -1
    for match in TOKEN.finditer(source):
        item = match[0]
        start = line
        line += item.count("\n")
        if item.isspace() or item.startswith(("//", "/*")):
            continue
        idx += 1
        if (
            item.isidentifier()
            and item not in KEYWORDS
            and not (match.start() and source[match.start() - 1].isdigit())
        ):
            last_identifier = idx
        gram.append((item, start))
        if len(gram) < GRAM:
            continue
        at = idx - GRAM + 1
        key = hashlib.blake2b(
            "\0".join(t for t, _ in gram).encode(), digest_size=8
        ).hexdigest()
        while window and window[-1][0] >= key:
            window.pop()
        window.append((key, at, gram[0][1], line, last_identifier))
        while window[0][1] <= at - WINDOW:
            window.popleft()
        if at >= WINDOW - 1 and last != window[0][1]:
            yield window[0]
            last = window[0][1]


def build(sources, read):
    docs = []
    entries = defaultdict(list)
    for lib in sources:
        for file in lib["files"]:
            url = f'https://raw.githubusercontent.com/{lib["repo"]}/{lib["commit"]}/{file}'
            source = read(url)
            doc = {k: lib[k] for k in ("name", "version", "license", "repo", "commit")}
            doc.update(path=file, sha256=hashlib.sha256(source).hexdigest())
            index = len(docs)
            docs.append(doc)
            for key, at, first, last, _ in fingerprints(source.decode("utf-8-sig")):
                if len(entries[key]) <= 8:
                    entries[key].append([index, at, first, last])
    return {
        "schema": 1,
        "documents": docs,
        "hashes": {k: v for k, v in entries.items() if len(v) <= 8},
    }


@lru_cache(maxsize=1)
def catalog():
    with gzip.open(CATALOG / "fingerprints.sift", "rt") as handle:
        return json.load(handle)


def matches(path, source, index):
    active = {}
    found = []

    def finish(doc, span):
        begin, end, src_start, src_end, ref_start, ref_end, last_identifier = span
        length = end - begin + GRAM
        if length < MIN_TOKENS or last_identifier < begin:
            return
        ident = hashlib.sha256(f"{path}:{doc}:{begin}:{end}".encode()).hexdigest()[:24]
        found.append(
            dict(
                id=ident,
                region=f"{path}:{begin}:{end}",
                path=path,
                first=src_start,
                last=src_end,
                refFirst=ref_start,
                refLast=ref_end,
                tokens=length,
                reference=index["documents"][doc],
                decision="pending",
            )
        )

    for key, at, first, last, last_identifier in fingerprints(source):
        for doc, ref, rfirst, rlast in index["hashes"].get(key, []):
            group = (doc, ref - at)
            span = active.get(group)
            if span and at - span[1] <= GRAM:
                span[1], span[3], span[5], span[6] = at, last, rlast, last_identifier
            else:
                if span:
                    finish(doc, span)
                active[group] = [at, at, first, last, rfirst, rlast, last_identifier]
        if len(active) > 512:
            for g, s in list(active.items()):
                if s[1] + GRAM < at:
                    finish(g[0], s)
                    del active[g]
    for (doc, _), span in active.items():
        finish(doc, span)
    return sorted(found, key=lambda m: (-m["tokens"], m["first"]))


def inspect(files):
    out = []
    truncated = False
    for path, text in files.items():
        hits = matches(path, text, catalog())
        digest = hashlib.sha256(text.encode()).hexdigest()
        for hit in hits[:40]:
            hit["digest"] = digest
        out.extend(hits[:40])
        truncated |= len(hits) > 40
        if len(out) > 400:
            truncated = True
            break
    return out[:400], truncated


def with_reviews(report):
    grouped = {}
    for hit in report.get("snippets", []):
        if hit["decision"] != "accepted":
            continue
        ref = hit["reference"]
        c = grouped.setdefault(
            ref["name"],
            dict(
                ecosystem="C/C++",
                name=ref["name"],
                version="?",
                exact=False,
                status="snippet",
                advisories=[],
                licenses=[],
                evidence=[],
            ),
        )
        if ref["license"] not in c["licenses"]:
            c["licenses"].append(ref["license"])
        c["evidence"].append(
            dict(
                path=f'{hit["path"]}#L{hit["first"]}-L{hit["last"]}',
                role="snippet",
                requested="Эталон " + ref["version"],
            )
        )
    report["components"].extend(grouped.values())
    return report


if __name__ == "__main__":

    def read_public(url):
        with urlopen(url, timeout=25) as response:
            return response.read()

    index = build(json.loads((CATALOG / "sources.json").read_text()), read_public)
    (CATALOG / "fingerprints.sift").write_bytes(
        gzip.compress(
            json.dumps(index, separators=(",", ":")).encode(), compresslevel=9, mtime=0
        )
    )
    print(
        f'Эталонных файлов: {len(index["documents"])}. Отпечатков: {len(index["hashes"])}.'
    )
