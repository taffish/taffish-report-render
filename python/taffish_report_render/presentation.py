"""Compile local display assets without ever reading the rendered DOM."""
from __future__ import annotations
from copy import deepcopy
import math
from pathlib import Path
import re
import xml.etree.ElementTree as ET

from . import cli


def graphic(root, relative, crop=None):
    path = cli.resolve_path(root, relative)
    if path.suffix.lower() not in cli.IMAGE_MIME_TYPES:
        raise cli.RenderError(f"unsupported presentation image: {relative}")
    raw = path.read_bytes()
    if not raw:
        raise cli.RenderError(f"empty image: {relative}")
    if path.suffix.lower() == ".svg":
        if re.search(rb"<!ENTITY|<!DOCTYPE|<\?xml-stylesheet", raw, re.I):
            raise cli.RenderError(f"unsafe SVG declarations: {relative}")
        try:
            svg = ET.fromstring(raw)
        except ET.ParseError as exc:
            raise cli.RenderError(f"invalid SVG {relative}: {exc}") from exc
        if svg.tag.split("}")[-1] != "svg":
            raise cli.RenderError(f"not SVG: {relative}")
        for node in svg.iter():
            if node.tag.split("}")[-1].lower() in {"script","foreignobject","iframe","object","embed"}:
                raise cli.RenderError(f"active SVG content: {relative}")
            for key, value in node.attrib.items():
                key = key.split("}")[-1].lower()
                if key.startswith("on") or (key in {"href","src"} and not value.strip().startswith("#")):
                    raise cli.RenderError(f"external or active SVG attribute: {relative}")
            if any(re.search(r"@import|url\(\s*['\"]?(?!#)[^#'\")\s]", value, re.I)
                   for value in [node.text or "", *node.attrib.values()]):
                raise cli.RenderError(f"unsupported external SVG style: {relative}")
        if crop is not None:
            try:
                ox, oy, width, height = map(float, re.split(r"[,\s]+", svg.get("viewBox", "").strip()))
                x, y, w, h = crop
                if not (all(math.isfinite(n) for n in [ox,oy,width,height,x,y,w,h])
                        and w > 0 and h > 0 and ox <= x and oy <= y
                        and x + w <= ox + width and y + h <= oy + height):
                    raise ValueError
            except (ValueError, TypeError):
                raise cli.RenderError(f"viewbox outside source geometry: {relative}") from None
            svg.set("viewBox", " ".join(map(str, crop)))
            svg.set("width", str(w))
            svg.set("height", str(h))
            raw = ET.tostring(svg, encoding="utf-8")
    elif crop is not None:
        raise cli.RenderError(f"viewbox requires SVG: {relative}")
    elif not {".png":raw.startswith(b"\x89PNG\r\n\x1a\n"), ".webp":raw.startswith(b"RIFF") and raw[8:12]==b"WEBP",
              ".jpg":raw.startswith(b"\xff\xd8"),".jpeg":raw.startswith(b"\xff\xd8")}[path.suffix.lower()]:
        raise cli.RenderError(f"image bytes do not match extension: {relative}")
    return cli.data_uri_from_bytes(raw, cli.mime_type_for_path(path))


def _heading(column):
    """Preserve the reader's localized label and unit for both table layouts."""
    label, unit = column["label"], column.get("unit")
    if not unit:
        return label
    if isinstance(label, str) and isinstance(unit, str):
        return f"{label} ({unit})"
    languages = label if isinstance(label, dict) else unit
    return {
        lang: f"{label[lang] if isinstance(label, dict) else label} "
              f"({unit[lang] if isinstance(unit, dict) else unit})"
        for lang in languages if not isinstance(unit, dict) or lang in unit
    }


def table_for(slide, by_id, root):
    cols = slide["columns"]
    if "rows" in slide:
        rows = slide["rows"]
        headers = cols
    else:
        owner = by_id[slide["components"][1]]
        names, source = cli.read_delimited_table(cli.resolve_path(root, owner["source"]))
        key = slide["row_key"]
        requested = set(slide["row_ids"])
        if not set(cols + [key]) <= set(names) or len(set(names)) != len(names):
            raise cli.RenderError(f"{slide['id']}: ambiguous or missing column")
        matches = [r for r in source if r[key] in requested]
        if len(matches) != len(requested) or {r[key] for r in matches} != requested:
            raise cli.RenderError(f"{slide['id']}: ambiguous or missing row key")
        rows = [[row[c] for c in cols] for row in matches]
        labels = {c["key"]: _heading(c) for c in owner.get("columns", [])}
        headers = [labels.get(c, c) for c in cols]
    return dict(headers=headers, rows=rows, note=slide.get("table_note", ""))


def project(doc, views, root: Path, ctx=None):
    """Prepare a typed slide payload and validate even when called by lint."""
    by_id = {c["id"]:c for section in doc["sections"] for c in section.get("components", [])}
    by_id.update({c["id"]:c for c in doc.get("presentation", {}).get("resources", [])})
    sources = {}
    for ident, c in by_id.items():
        if c["type"] == "plot_card":
            sources[ident] = c.get("image_by_language") or {lang:c["image"] for lang in doc["languages"]}
    data = deepcopy(views)
    brand = deepcopy(doc.get("brand", {}))
    for name in ("logo_light", "logo_dark"):
        if brand.get(name):
            brand[name] = graphic(root, brand[name])
    used = {}
    cache = {}
    def images(ident, crop=None):
        result = {}
        for lang, rel in sources[ident].items():
            key = (rel, tuple(crop or []))
            if key not in cache:
                cache[key] = graphic(root, rel, crop)
            result[lang] = cache[key]
        return result

    for ident in sources:
        images(ident)
    for slide in data.get("slides", []):
        for i, ident in enumerate(slide.get("components", [])):
            c = by_id[ident]
            if ident not in used:
                used[ident] = {key:c[key] for key in ("type","title","alt","caption","metrics","legend","citations") if key in c}
            if ident in sources:
                used[ident]["images"] = images(ident)
                if slide.get("figures"):
                    item = slide["figures"][i]
                    if "viewbox" in item:
                        item["images"] = images(ident, item["viewbox"])
        if slide.get("layout") == "figure_table":
            slide["table"] = table_for(slide, by_id, root)
        if slide.get("artwork"):
            rel = slide["artwork"]
            slide["artwork"] = graphic(root, rel)
            if ctx:
                cli.record_asset(ctx,"image",slide["id"],rel,cli.resolve_path(root,rel))
    if not data.get("slides"):
        return {}
    data.update(components=used, project=doc["project"], brand=brand, legends=doc.get("legends", []))
    return data
