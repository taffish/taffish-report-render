"""Independent HTML details: digest-addressed chunks, lazy index and recursive audit.

Chunks are byte ranges, not a rewriting scheme. Only our explicit native protocol
allows splitting; opaque reports are indivisible. Linked resource pages never
contribute to the logical detail count.
"""

from __future__ import annotations

import base64
import hashlib
import json
import re
from typing import Any

_INDEX = '<script type="application/json" id="embedded-subreports-data">'
_PROTOCOL = '<script type="application/json" data-trr-details='
_HEADER = re.compile(re.escape(_PROTOCOL) + r'"(\d+)">([^<]*)</script>')
_BLOCK = re.compile(r'<script type="application/octet-stream" data-trr-block="([a-f0-9]{64})">([^<]*)</script>')
# Only renderer-owned reports opted into native sharing reach this splitter.
# No parsing/replacing script syntax, and no reliance on indentation or filenames.
_BOUNDARIES = re.compile(
    rb'<style>|</style>|<script(?: [^>]*?)?>|</script>|data:image/[\w+.-]+;base64,[A-Za-z0-9+/=]{100,}'
)
_MAX_DEPTH = 64
_MAX_DOCUMENT = 100_000_000
_MAX_TOTAL = 400_000_000


def _error(message):
    from .cli import RenderError
    raise RenderError(f"embedded details: {message}")


def _digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def is_native(data: bytes) -> bool:
    return _PROTOCOL.encode() in data and b'data-template="taffish-flow-report"' in data[:1024]


def _index(html: str):
    _, present, tail = html.partition(_INDEX)
    if not present:
        _error("missing index")
    content, end, _ = tail.partition("</script>")
    if not end:
        _error("truncated index")
    try:
        entries = json.loads(content)
    except ValueError:
        _error("malformed index")
    if not isinstance(entries, list) or not all(isinstance(e, dict) for e in entries):
        _error("expected an array of index records")
    return entries


def _metadata(html, entries):
    from .cli import script_safe_json

    headers = _HEADER.findall(html)
    if len(headers) != 1:
        _error("missing or duplicate protocol header")
    version, raw = headers[0]
    if version != "1":
        return None
    try:
        data = json.loads(raw)
    except ValueError:
        _error("malformed protocol header")
    if (not isinstance(data, dict) or data.get("sharing") not in ("native", "document", "off")
            or data.get("index_sha256") != _digest(script_safe_json(entries).encode())):
        _error("bad protocol or index digest")
    return data


def _split(raw: bytes):
    pos = 0
    for match in _BOUNDARIES.finditer(raw):
        start, end = match.span()
        if start > pos:
            yield raw[pos:start]
        yield raw[start:end]
        pos = end
    if pos < len(raw):
        yield raw[pos:]


def _children(html, depth, budget):
    if not is_native(html.encode()):
        return None, []
    if depth >= _MAX_DEPTH:
        _error("detail depth exceeds 64")
    if not _HEADER.search(html):
        _error("invalid protocol header")
    if _HEADER.search(html).group(1) != "1":
        return None, []
    from .inspection import SEAL
    seal = SEAL.search(html)
    if not seal or _digest(html[:seal.start()].encode()) != seal[1]:
        _error("missing or invalid native document digest")
    entries = _index(html)
    header = _metadata(html, entries)
    _unpack(html, entries, depth + 1, budget)
    return header, [e for e in entries if e.get("detail_id")]


def _summary(entry):
    return {k: entry[k] for k in ("detail_id", "detail_languages", "sha256", "complete", "children")}


def payloads(entries: list[dict], sharing: str, manifest: dict | None = None,
             source_digests: dict[str, str] | None = None) -> tuple[list[dict], str]:
    """Compile a small index plus an inert pool without nesting executable markup."""
    from .cli import script_safe_json

    components = {c["id"]: c for section in (manifest or {}).get("sections", [])
                  for c in section.get("components", []) if c.get("type") == "native_subreport"}
    index: list[dict[str, Any]] = []
    blocks: dict[str, bytes] = {}
    budget = [_MAX_TOTAL]
    for entry in entries:
        uid, html = entry["id"], entry["html"]
        raw = html.encode("utf-8")
        if not raw:
            _error(f"empty document: {uid}")
        component = components.get(uid, entry if manifest is None else {})
        budget[0] -= len(raw)
        if len(raw) > _MAX_DOCUMENT or budget[0] < 0:
            _error(f"detail size limit exceeded: {uid}")
        header, children = _children(html, 0, budget)
        native = sharing == "native" and header and header["sharing"] == "native"
        chunks = _split(raw) if native else [raw]
        parts = []
        for chunk in chunks:
            sha = _digest(chunk)
            blocks.setdefault(sha, chunk)
            parts.append(sha)
        record = {
            "id": uid, "sha256": _digest(raw), "bytes": len(raw), "parts": parts,
            "mode": "native" if native else "opaque",
            "reason": "native-v1" if native else ("sharing-disabled" if header else "legacy-or-unsupported"),
            "complete": bool(header) and all(c["complete"] for c in children),
            "children": [_summary(child) for child in children],
        }
        if component:
            record["detail_id"] = component.get("detail_id", uid)
            record["detail_languages"] = component.get("detail_languages", [])
        index.append(record)
    # A linked-only entry has an identity and a source digest, but no openable
    # in-document payload, and we cannot claim knowledge of its descendants.
    for uid, component in components.items():
        if component.get("embed_policy") == "never":
            index.append({
                "id": uid, "detail_id": component.get("detail_id", uid),
                "detail_languages": component.get("detail_languages", []), "mode": "linked",
                "sha256": (source_digests or {}).get(uid, ""), "children": [], "complete": False,
            })
    inventory_entries(index)
    header = {"sharing": sharing, "index_sha256": _digest(script_safe_json(index).encode())}
    scripts = [_PROTOCOL + '"1">' + script_safe_json(header) + "</script>"]
    for sha, block in blocks.items():
        scripts.append(f'<script type="application/octet-stream" data-trr-block="{sha}">'
                       f'{base64.b64encode(block).decode("ascii")}</script>')
    return index, "\n".join(scripts)


def _unpack(html, entries, depth, budget):
    blocks = {}
    for match in _BLOCK.finditer(html):
        if match.end(2) - match.start(2) > 4 * ((_MAX_DOCUMENT + 2) // 3):
            _error("oversized block")
        sha, value = match.groups()
        if sha in blocks:
            _error("duplicate block")
        try:
            raw = base64.b64decode(value, validate=True)
        except ValueError:
            _error("invalid base64 block")
        if not raw or _digest(raw) != sha:
            _error("block digest mismatch")
        blocks[sha] = raw
    used = set()
    result = []
    inventory_entries(entries)
    for entry in entries:
        if entry.get("mode") == "linked":
            continue
        parts = entry.get("parts")
        if not isinstance(parts, list) or not parts or not all(isinstance(p, str) and p in blocks for p in parts):
            _error(f"missing block for {entry.get('id')}")
        used.update(parts)
        size = sum(len(blocks[p]) for p in parts)
        budget[0] -= size
        if size > _MAX_DOCUMENT or budget[0] < 0:
            _error("detail size limit exceeded")
        if size != entry.get("bytes"):
            _error("document size mismatch")
        raw = b"".join(blocks[p] for p in parts)
        if _digest(raw) != entry.get("sha256"):
            _error("document digest mismatch")
        try:
            body = raw.decode("utf-8")
        except UnicodeError:
            _error("invalid UTF-8 document")
        header, children = _children(body, depth, budget)
        complete = bool(header) and all(c["complete"] for c in children)
        if entry.get("children") != [_summary(c) for c in children] or entry.get("complete") != complete:
            _error("inconsistent child index")
        result.append({**entry, "html": body})
    if set(blocks) != used:
        _error("unreferenced blocks")
    return result


def unpack(html: str) -> list[dict]:
    """Reconstruct and authenticate every reachable document for inspect-html."""
    entries = _index(html)
    if _PROTOCOL not in html:
        if not all("html" in e and "parts" not in e for e in entries) or _BLOCK.search(html):
            _error("missing protocol header")
        return entries
    if not _metadata(html, entries):
        _error("unsupported protocol")
    return _unpack(html, entries, 0, [_MAX_TOTAL])


def inventory_entries(entries: list[dict]) -> dict:
    direct, seen, identities, ids = set(), set(), {}, set()
    complete = True

    def visit(e, stack):
        nonlocal complete
        uid = e["detail_id"]
        if uid in stack or len(stack) >= _MAX_DEPTH:
            _error("cycle/depth: " + " -> ".join(stack + [uid]))
        identity = (e.get("sha256"), sorted(e.get("detail_languages", [])))
        if identities.setdefault(uid, identity) != identity:
            _error(f"conflicting content/languages for detail_id: {uid}")
        seen.add(uid)
        complete = complete and bool(e.get("complete"))
        for child in e.get("children", []):
            visit(child, stack + [uid])

    for entry in entries:
        if not entry.get("id") or entry["id"] in ids:
            _error("missing or duplicate entry id")
        ids.add(entry["id"])
        if entry.get("detail_id"):
            direct.add(entry["detail_id"])
            visit(entry, [])
    return {"direct": sorted(direct), "nested": sorted(seen - direct),
            "total": len(seen), "complete": complete}


def inventory(html: str) -> dict:
    entries = _index(html)
    unpack(html)
    return inventory_entries(entries)
