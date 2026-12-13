"""Compile presentation order and reading anchors without opening any asset."""

from __future__ import annotations

from copy import deepcopy
from typing import Any

Doc = dict[str, Any]


def unused_slides(spec: Doc) -> list[str]:
    presentation = spec.get("presentation", {})
    if not presentation.get("decks"):
        return []
    used = {sid for deck in presentation["decks"] for sid in deck["slides"]}
    return [s["id"] for s in presentation["slides"] if s["id"] not in used]


def _fail(path: str, reason: str) -> None:
    raise ValueError(f"E_VIEW {path}: {reason}")


def _table(page: Doc, path: str) -> None:
    ids = page["components"]
    if "columns" not in page:
        _fail(path, "figure_table requires columns")
    if "rows" in page:
        if len(ids) != 1 or {"row_ids", "row_key"} & page.keys():
            _fail(path, "rows require one plot; cannot also select table rows")
        for i, row in enumerate(page["rows"]):
            if len(row) != len(page["columns"]):
                _fail(f"{path}.rows[{i}]", "row width must match columns")
    elif len(ids) != 2 or not {"row_ids", "row_key"} <= page.keys():
        _fail(path, "expected one plot and one table with row_key and row_ids, or inline rows")
    elif any(not isinstance(col, str) for col in page["columns"]):
        _fail(path, "source table columns must be original field names")


def _page(page: Doc, path: str, sections: set[str], owners: dict[str, str],
          types: dict[str, str], resources: set[str], deferred: dict[str, str]) -> None:
    kind = page.setdefault("kind", "content")
    if "front_matter" in page and kind != "content":
        _fail(path + ".front_matter", "only available on content slides")
    if page.get("front_matter") and page.get("chapter_intro"):
        _fail(path, "front_matter cannot start a numbered chapter")
    body = {"components", "layout", "reader_component", "figures", "figure_legend"}
    table = {"columns", "rows", "row_key", "row_ids", "table_note", "rows_layout"}
    if "overview" in page and kind != "overview":
        _fail(path, "overview requires kind=overview")
    if kind in ("cover", "agenda", "end"):
        body.add("reader_section")
    elif page.get("reader_section") not in sections:
        _fail(path + ".reader_section", "expected explicit body section ID")
    if ("artwork" in page) != ("artwork_alt" in page):
        _fail(path, "artwork and artwork_alt must appear together")
    if kind != "content":
        invalid = sorted(page.keys() & (body | table))
        if invalid:
            _fail(path, f"{kind} cannot use {', '.join(invalid)}")
        return

    for field in ("components", "title", "summary"):
        if field not in page:
            _fail(path, f"content requires {field}")
    if "artwork" in page:
        _fail(path, "artwork belongs to frame pages")
    ids = page["components"]
    layout = page.setdefault("layout", "single")
    if layout != "figure_table" and table & page.keys():
        _fail(path, "table fields require layout=figure_table")
    if layout == "figure_table":
        _table(page, path)
        expected = ["plot_card"] if "rows" in page else ["plot_card", "table_preview"]
    elif layout == "models":
        expected = ["structure_viewer"] * len(ids)
    else:
        expected = ["plot_card"] * (2 if layout == "pair" else 1)
    if len(ids) != len(expected):
        _fail(path + ".components", f"{layout} requires {len(expected)} component(s)")
    for cid, ctype in zip(ids, expected):
        if cid not in deferred and types.get(cid) != ctype:
            _fail(path + ".components", f"expected {ctype} for {cid!r}")
    landing = page.get("reader_component")
    if resources.intersection(ids):
        if not landing:
            _fail(path, "presentation-only resources need an explicit body reader_component")
    else:
        landing = page.setdefault("reader_component", ids[0])
        if landing not in ids:
            _fail(path + ".reader_component", "must belong to this slide")
    if owners.get(landing, deferred.get(landing)) != page["reader_section"]:
        _fail(path + ".reader_component", f"{landing!r} does not belong to reader_section")

    if "figures" in page:
        figures = page["figures"]
        if len(figures) != expected.count("plot_card"):
            _fail(path + ".figures", "one descriptor per plot required")
        if sum("label" in f for f in figures) not in (0, len(figures)):
            _fail(path + ".figures", "provide labels for all figures or none")
        for i, f in enumerate(figures):
            if "viewbox" in f and min(f["viewbox"][2:]) <= 0:
                _fail(f"{path}.figures[{i}].viewbox", "width and height must be positive")


def build_views(manifest: Doc, *, deferred: dict[str, str] | None = None) -> Doc:
    """Resolve a validated effective document. Only pre-expansion validation defers IDs."""
    if not manifest.get("presentation"):
        return {}
    presentation = manifest["presentation"]
    sections = {s["id"] for s in manifest["sections"]}
    owners = {c["id"]: s["id"] for s in manifest["sections"] for c in s.get("components", [])}
    types = {c["id"]: c["type"] for s in manifest["sections"] for c in s.get("components", [])}
    resources = {r["id"] for r in presentation.get("resources", [])}
    types.update(dict.fromkeys(resources, "structure_viewer"))
    slides: dict[str, Doc] = {}
    for i, page in enumerate(deepcopy(presentation["slides"])):
        path = f"presentation.slides[{i}]"
        if page["id"] in slides:
            _fail(path + ".id", f"duplicate slide ID {page['id']!r}")
        _page(page, path, sections, owners, types, resources, deferred or {})
        slides[page["id"]] = page
    for sid, page in slides.items():
        if "target_slide" in page and page["target_slide"] not in slides:
            _fail(f"presentation.slides.{sid}.target_slide", f"unknown slide {page['target_slide']!r}")

    decks = deepcopy(presentation.get("decks")) or [
        {"id": "default", "title": deepcopy(manifest["project"]["title"]), "slides": list(slides)}
    ]
    default = presentation.get("default_deck", decks[0]["id"])
    seen: set[str] = set()
    for deck in decks:
        path = "presentation.decks." + deck["id"]
        if deck["id"] in seen:
            _fail(path, "duplicate deck ID")
        seen.add(deck["id"])
        members = set(deck["slides"])
        for sid in deck["slides"]:
            if sid not in slides:
                _fail(path + ".slides", f"unknown slide {sid!r}")
            target = slides[sid].get("target_slide")
            if target and target not in members:
                _fail(path + ".slides", f"target_slide {target!r} of {sid!r} is outside this deck")
        for cid, sid in deck.setdefault("entries", {}).items():
            page = slides.get(sid, {})
            if (sid not in members or cid in resources or
                    (cid not in page.get("components", []) and cid != page.get("reader_component"))):
                _fail(path + ".entries", f"{cid!r} must point to a matching page of this deck")
    if default not in seen:
        _fail("presentation.default_deck", f"unknown deck {default!r}")
    return {"slides": list(slides.values()), "decks": decks, "default_deck": default}
