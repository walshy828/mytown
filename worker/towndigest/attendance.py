"""Who attended a meeting, read off the top of its minutes by rules (no AI): members present and absent with their seat
role (Chair, Vice-Chair, Clerk), and the people "also present" with their titles (Town Planner, Recording Secretary,
Zoning Board of Appeals).

  Members present: Chair Lisa Braccio, Vice-Chair Debbie DeMuria and Member Alan Belniak.
  Absent: Members Marnie Hoolahan and Tom Truong
  Also present: Town Planner Karina Quinn, Colleen Stansfield, Business Administrator, and Susan Peghiny, Recording Secretary.

Formats differ by board and clerk. The parser is cautious: a piece that doesn't read as one person's name (two to four
capitalised words, no title words) is skipped, and minutes with two member lists (joint meetings, combined committees)
give no members at all, since it can't tell whose list is whose. Used by speaker_roles as a dated source of seats: the
meeting's own minutes, else the nearest minutes of the same board.
"""
from __future__ import annotations

import re

HEAD_CHARS = 3500
SEGMENT_CHARS = 450

_LABELS = [   # (pattern, kind); the first that matches at a position wins
    (r"(?:board |committee |commission )?members? (?:present|in attendance|sitting/present)", "member"),
    (r"(?:members? absent|not present|absent)", "absent"),
    (r"(?:also,? present(?: were)?|others? present|others in attendance|guests|visitors|staff present|"
     r"administration\s*:\s*present)", "also"),
    (r"(?:present|in attendance|attendees|roll call)", "member"),
]
_LABEL = re.compile("|".join(f"(?P<k{i}>\\b{p})" for i, (p, _) in enumerate(_LABELS)) + r"\s*(?:[:\-–—]|(?<=were))",
                    re.I)
_STOP = re.compile(
    r"(?i)(\bcall(?:ed)? (?:the )?(?:\w+ )*?(?:meeting )?(?:in)?to order|\bmeeting called|\bopening\b|\bclick here|"
    r"---\s*page|\bthose wishing|\bthe meeting being|\bapproval of|\bapprove minutes|\bregular/alternate|_{3,}|"
    r"\bfirst order of business|(?<![\w$.])\d{1,2}\.\s+[A-Z]|\b[IVX]{1,4}\.\s+[A-Z]|\b[A-H]\.\s+[A-Z]{3,}\b)")
# "... Absent: Jeffrey Klein Vice Chairman Tammi Rice called the meeting to order": the caller's name is not a list entry
_CALLER = re.compile(r"(?:(?:[Vv]ice[- ])?[Cc]hair(?:man|woman|person)?\s+)?(?:[A-Z][\w'’.-]*\s+){1,2}called\b")
_LINE_NO = re.compile(r"(?<![\d:,.$])\b\d{1,3}\b(?![\d:,.%/])")
_HONORIFIC = re.compile(r"\b(?:Mr|Mrs|Ms|Dr|Miss)\.?\s+")
_INITIAL = re.compile(r"\b[A-Z]\.\s*(?=[A-Z][a-z])")
_NOISE = re.compile(r"(?i)\b(?:via (?:zoom|phone|teams)|remotely|[–—-]\s*present\b|who joined\b.*$|joined\b.*$)")
_REMOTE = re.compile(r"(?i)\bremote(?:ly)? (?:participant|present)\b")     # ends a row of the ZBA's table
_PAREN = re.compile(r"\(([^)]*)\)")
_PAREN_NOTE = re.compile(r"(?i)arriv|left|depart|join|remote|zoom|phone|until|after|acting|p\.?m\b|a\.?m\b")

_ROLES = {"chair": "Chair", "chairman": "Chair", "chairwoman": "Chair", "chairperson": "Chair",
          "vice chair": "Vice-Chair", "vice-chair": "Vice-Chair", "vice chairman": "Vice-Chair",
          "vice-chairman": "Vice-Chair", "co-chair": "Co-Chair", "clerk": "Clerk", "secretary": "Secretary",
          "treasurer": "Treasurer"}
_ROLE_PREFIX = re.compile(r"(?i)^(vice[- ]chair(?:man)?|co-chair|chair(?:man|woman|person)?|clerk|members?|trustees?|"
                          r"commissioners?)\b\s*")
_TITLE_WORDS = set("""administrator planner director superintendent agent assessor consultant secretary manager engineer
counsel attorney officer commissioner coordinator principal chief accountant admin representative rep liaison board
committee commission department dept trustee student resident residents town assistant asst deputy business health
recording minutes school finance member members chair vice clerk treasurer authority council superintendent's
chairman chairwoman chairperson none
""".split())
_JUST_LABEL = {"board", "members", "member", "committee", "commission", "trustees", "board members", "committee members"}
_NAME_WORD = re.compile(r"^[A-Z][a-z'’][a-zA-Z'’\-]*$|^(?:de|van|von|da|del|la|le|O’|O')$")


def _clean_head(text: str) -> str:
    head = re.sub(r"\s+", " ", (text or "")[:HEAD_CHARS])
    return head.replace("--- page 1 ---", " ")


_BODY_BEFORE = re.compile(r"(?:Committee|Board|Subcommittee|Commission|Trust|Council)\s*:\s*$")


def _segments(head: str) -> list[tuple[str, str]]:
    """[(kind, text)]; kind 'joint' marks a member list headed by a body's name ("... School Committee: Present:")."""
    marks = []
    for m in _LABEL.finditer(head):
        i = next(int(k[1:]) for k, v in m.groupdict().items() if v)
        kind = _LABELS[i][1]
        if kind == "member" and _BODY_BEFORE.search(head[max(0, m.start() - 40):m.start()]):
            kind = "member:joint"
        marks.append((m.start(), m.end(), kind, m.group(0).lower()))
    out = []
    for n, (s, e, kind, label) in enumerate(marks):
        end = marks[n + 1][0] if n + 1 < len(marks) else len(head)
        seg = head[e:min(end, e + SEGMENT_CHARS)]
        for rx in (_CALLER, _STOP):
            stop = rx.search(seg)
            if stop:
                seg = seg[:stop.start()]
        if "administration" in label:
            kind = "also:Administration"
        out.append((kind, seg))
    return out


def _is_title(words: list[str]) -> bool:
    return any(w.lower().strip(".,()") in _TITLE_WORDS for w in words)


def _split_name(token: str) -> tuple[str | None, str | None]:
    """'Town Planner Karina Quinn' -> ('Karina Quinn', 'Town Planner'); 'Business Administrator' -> (None, title)."""
    words = token.split()
    k = len(words)
    while k > 0 and _NAME_WORD.match(words[k - 1]) and words[k - 1].lower() not in _TITLE_WORDS:
        k -= 1
    name, rest = words[k:], words[:k]
    if not 2 <= len(name) <= 3 or len([w for w in name if len(w) > 1]) < 2:
        name, rest = [], words
    rest_t = " ".join(rest).strip(" ,.;:-–—")
    title = rest_t if rest and _is_title(rest) else None
    return (" ".join(name) or None), title


def _pieces(seg: str) -> list[dict]:
    seg = _HONORIFIC.sub("", _INITIAL.sub("", _LINE_NO.sub(" ", _REMOTE.sub(";", seg))))
    seg = _PAREN.sub(lambda m: " " if _PAREN_NOTE.search(m.group(1)) else m.group(0), seg)   # "(joined at 5:42, left ...)"
    people: list[dict] = []
    for group in re.split(r";", seg):
        items: list[dict] = []
        for tok in re.split(r",|\band\b|(?<=[a-z]{2})\.\s+|•|●|○", group):
            notes = []
            for p in _PAREN.findall(tok):
                if not _PAREN_NOTE.search(p):
                    notes.append(p.strip())
            tok = _NOISE.sub(" ", _PAREN.sub(" ", tok))
            tok = re.sub(r"\s+", " ", tok).strip(" .:-–—")
            if not tok:
                continue
            if tok.lower() in _JUST_LABEL:
                continue
            if tok.lower() in _ROLES:                               # "Bob Bezokas, Chair"
                items.append({"role_only": _ROLES[tok.lower()]})
                continue
            role = None
            m = _ROLE_PREFIX.match(tok)
            if m:
                role = _ROLES.get(m.group(1).lower().replace("  ", " "))
                tok = tok[m.end():].strip()
            name, title = _split_name(tok) if tok else (None, None)
            for n in notes:          # "(Chair)", "(Conservation Agent)", "(ZBA)"
                r = _ROLES.get(n.lower())
                if r:
                    role = role or r
                elif name and _is_title(n.split()):
                    title = title or n
            if name:
                items.append({"name": name, "role": role, "title": title})
            elif title or (tok and _is_title(tok.split())):
                items.append({"title_only": title or tok})
        named = [x for x in items if "name" in x]
        loose = [x for x in items if "name" not in x]
        if len(named) == 1 and len(loose) == 1 and "title_only" in loose[0] and not named[0]["title"]:
            named[0]["title"] = loose[0]["title_only"]          # "Health Director, Taylor West"
            items = named
        for n, x in enumerate(items):
            if "name" in x:
                continue
            prev = next((y for y in reversed(items[:n]) if "name" in y), None)
            nxt = next((y for y in items[n + 1:] if "name" in y), None)
            if "role_only" in x:                                  # "Bob Bezokas, Chair"
                if prev and not prev["role"]:
                    prev["role"] = x["role_only"]
            elif prev and not prev["title"] and not prev.get("_titled_next"):
                prev["title"] = x["title_only"]                   # "Colleen Stansfield, Business Administrator"
            elif nxt and not nxt["title"]:
                nxt["title"] = x["title_only"]                    # "Town Planner, Karina Quinn"
                nxt["_titled_next"] = True
        people += [{k: v for k, v in x.items() if not k.startswith("_")} for x in items if "name" in x]
    return people


_TITLE_RUN = r"((?:[A-Z][\w.’'&-]*|of|the|and|for|at)(?:\s+(?:[A-Z][\w.’'&-]*|of|the|and|for|at)){0,7}?)"


def title_in_text(text: str, name: str) -> str | None:
    """"Keith Lavoie, Assistant Superintendent of Operations, reviewed ...": the title written after the name in the
    body of the minutes, if one is."""
    first, last = name.split()[0], name.split()[-1]
    rx = re.compile(rf"\b{re.escape(first)}(?:\s+[A-Z]\.)?\s+{re.escape(last)},\s+{_TITLE_RUN}\s*[,.;:]")
    for m in rx.finditer(re.sub(r"\s+", " ", text or "")):
        t = m.group(1).strip()
        words = t.split()
        if words and words[0][0].isupper() and _is_title(words) and not _ROLE_PREFIX.match(t) and len(t) <= 80:
            return t
    return None


def parse(text: str) -> list[dict]:
    """[{name, status: present|absent|also, role, title, generic}], in the order the minutes list them. `generic`: the
    title is only the list's heading ("Administration"), not the person's own."""
    segs = _segments(_clean_head(text))
    if sum(1 for k, _ in segs if k == "member:joint") > 1:    # joint meeting: whose list is whose?
        segs = [(k, s) for k, s in segs if k.startswith("also")]
    segs = [("member" if k == "member:joint" else k, s) for k, s in segs]
    out: list[dict] = []
    seen: set[str] = set()
    for kind, seg in segs:
        default_title = kind.split(":", 1)[1] if ":" in kind else None
        for p in _pieces(seg):
            key = p["name"].lower()
            if key in seen:
                continue
            seen.add(key)
            status = {"member": "present", "absent": "absent"}.get(kind, "also")
            title = p["title"]
            if status != "also" and title and not p["role"]:
                status = "also"                                 # a member list entry with a staff title
            if status == "also" and not title:
                title = title_in_text(text, p["name"])          # named with a title further down the minutes
            generic = status == "also" and not title and bool(default_title)
            if generic:
                title = default_title                           # "Administration: Present: ..."
            out.append({"name": p["name"], "status": status, "role": p["role"] if status != "also" else None,
                        "title": title, "generic": generic})
    return out
