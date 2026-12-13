"""Opt-in conversion of a presentation prototype. Never infer ambiguous bindings."""
from __future__ import annotations

import re
from collections import defaultdict
from copy import deepcopy
from typing import Any

from .spec import validate_extensions

Doc = dict[str, Any]


def _fail(path: str, message: str) -> None:
    raise ValueError(f"E_PROTOTYPE {path}: {message}")


def _put(data: Doc, key: str, value: Any, path: str) -> None:
    if key in data and data[key] != value:
        _fail(path + "." + key, "conflicting values; resolve before migrating")
    data[key] = value


def _local(data: Doc, field: str, path: str) -> None:
    en = field + "_en"
    if en not in data:
        return
    if field not in data:
        _fail(path + "." + en, f"missing {field}")
    original = data[field]
    english = data.pop(en)
    if isinstance(original, dict):
        _put(original, "en", english, path + "." + field)
    elif isinstance(original, str) and isinstance(english, str):
        data[field] = {"zh": original, "en": english}
    else:
        _fail(path + "." + field, "invalid translation pair")


def _paired(a: Any, b: Any, path: str) -> Any:
    if a == b and type(a) is type(b):
        return a
    if not isinstance(a, str) or not isinstance(b, str):
        _fail(path, "different numeric values or cell types")
    if re.findall(r"[-+]?\d+(?:\.\d+)?", a) != re.findall(r"[-+]?\d+(?:\.\d+)?", b):
        _fail(path, "different numeric values")
    return {"zh": a, "en": b}


def _rows(page: Doc, path: str) -> None:
    rows = page.get("rows")
    english = page.pop("rows_en", rows)
    if not isinstance(rows, list) or len(rows) < 2 or not isinstance(english, list) or len(rows) != len(english):
        _fail(path + ".rows", "expected matching tables including headers and data")
    if not rows[0] or not isinstance(rows[0], list):
        _fail(path + ".rows", "invalid header row")
    result = []
    for r, (a, b) in enumerate(zip(rows, english)):
        field = f"{path}.rows[{r}]"
        if not isinstance(a, list) or not isinstance(b, list) or len(a) != len(rows[0]) or len(b) != len(a):
            _fail(field, "inconsistent width")
        if r and a[0] != b[0]:
            _fail(field, "row keys differ; supply a stable first column in both languages")
        result.append([_paired(x, y, f"{field}[{i}]") for i, (x, y) in enumerate(zip(a, b))])
    keys = [str(row[0]) for row in result[1:]]
    if len(set(keys)) != len(keys):
        _fail(path + ".rows", "duplicate first-column row key")
    _put(page, "columns", result[0], path)
    page["rows"] = result[1:]
    _put(page, "layout", "figure_table", path)


def _image(component: Doc, english: str, path: str) -> None:
    images = component.setdefault("image_by_language", {})
    if "image" in component:
        _put(images, "zh", component.pop("image"), path)
    _put(images, "en", english, path)
    if "alt" not in component:
        _fail(path, "translated image requires explicit alt text on the body component")


def _figures(page: Doc, body: dict[str, Doc], path: str) -> None:
    figures = []
    for i, cid in enumerate(page["components"]):
        if cid not in body or body[cid]["type"] != "plot_card":
            _fail(path + ".figure", f"{cid!r} is not a plot_card")
        prefix = "second_" if i else ""
        label = prefix + "figure_label"
        view = prefix + "figure_viewbox"
        image = prefix + "image_en"
        descriptor = {}
        if image in page:
            _image(body[cid], page.pop(image), path + "." + image)
        _local(page, label, path)
        if label in page:
            descriptor["label"] = page.pop(label)
        if view in page:
            values = page.pop(view)
            if isinstance(values, str):
                try:
                    values = [float(v) for v in re.split(r"[,\s]+", values.strip())]
                except ValueError:
                    _fail(path + "." + view, "invalid viewBox")
            descriptor["viewbox"] = values
        figures.append(descriptor)
    if any(figures):
        _put(page, "figures", figures, path)


def _delivery(data: Doc, body: dict[str, Doc]) -> None:
    if "configuration" in data:
        _put(data, "configuration_path", data.pop("configuration"), "delivery")
    sources = data.get("sources")
    if not isinstance(sources, dict):
        return
    targets = defaultdict(list)
    for cid, item in body.items():
        for field in ("image", "source", "path", "static_image", "pdb"):
            if field in item:
                targets[item[field]].append((cid, field, None))
        for lang, image in item.get("image_by_language", {}).items():
            targets[image].append((cid, "image", lang))
    data["sources"] = []
    for source, record in sources.items():
        path = f"delivery.sources.{source}"
        if not isinstance(record, dict) or not isinstance(record.get("files"), list) or not record["files"]:
            _fail(path, "expected non-empty files array")
        options = targets[source]
        if len(options) != 1:
            _fail(path, f"bind explicitly; candidate component/assets: {options!r}")
        cid, asset, language = options[0]
        files = record.pop("files")
        if "kind" in record:
            _put(record, "role", record.pop("kind"), path)
        _put(record, "component", cid, path)
        if record.get("role") == "exact":
            _put(record, "asset", asset, path)
        if language:
            _put(record, "language", language, path)
        if record.get("role") == "prior" and not {"prior_package_id", "package_id"} <= record.keys():
            _fail(path, "prior requires both the original and carrying package IDs")
        record.setdefault("package_id", "current")
        for file in files:
            entry = dict(record)
            _put(entry, "path", file, path)
            data["sources"].append(entry)


def _page(page: Doc, path: str, candidates: Doc, sections: set[str], body: Doc, owners: Doc,
          presentation: Doc) -> None:
    for field in ("title", "summary", "summary_short", "artwork_alt", "chapter_label", "agenda_title",
                  "table_note", "figure_legend", "structure_note", "structure_title"):
        _local(page, field, path)
    if "case_target" in page:
        target = page.pop("case_target")
        options = candidates.get(target, [])
        if len(options) != 1:
            _fail(path + ".case_target", f"ambiguous/missing {target!r}; candidates: {options!r}")
        _put(page, "target_slide", options[0], path)
    figure = page.pop("figure", None)
    if "overview" in page:
        _put(page, "kind", "overview", path)
        if "overview_en" in page:
            a, b = page["overview"], page.pop("overview_en")
            if not isinstance(a, list) or not isinstance(b, list) or len(a) != len(b):
                _fail(path + ".overview", "mismatching overview translations")
            page["overview"] = [_paired(x, y, path + ".overview") for x, y in zip(a, b)]
    if page.get("chapter_intro") and figure in sections:
        _put(page, "kind", "chapter", path)
    kind = page.get("kind", "content")
    if kind in ("cover", "agenda", "end"):
        if figure is not None and (figure != "deck_" + kind or figure in body):
            _fail(path + ".figure", "not an unambiguous frame placeholder; preserve body references explicitly")
        return
    if kind in ("overview", "chapter"):
        if figure is not None:
            _put(page, "reader_section", figure, path)
        return
    if figure not in body:
        _fail(path + ".figure", f"unknown body component {figure!r}")
    page.setdefault("reader_section", owners[figure])
    if sum(k in page for k in ("second_figure", "structure_file", "rows")) > 1:
        _fail(path, "cannot mix paired figures, rows or models")
    if "structure_file" in page:
        resource = {"type": "structure_viewer", "id": "model-" + page["id"], "pdb": page.pop("structure_file")}
        for field in ("note", "title", "metrics"):
            if "structure_" + field in page:
                resource[field] = page.pop("structure_" + field)
        presentation.setdefault("resources", []).append(resource)
        _put(page, "layout", "models", path)
        _put(page, "components", [resource["id"]], path)
        _put(page, "reader_component", figure, path)
        return
    ids = [figure]
    if "second_figure" in page:
        ids.append(page.pop("second_figure"))
        _put(page, "layout", "pair", path)
    if "rows" in page:
        _rows(page, path)
    _put(page, "components", ids, path)
    _figures(page, body, path)



def migrate_prototype(spec: Doc) -> Doc:
    """Produce a new tree or fail before writing. Callers run the full base validator too."""
    doc = deepcopy(spec)
    if doc.get("schema_version", "0.1") not in ("0.1", "0.2"):
        _fail("schema_version", "unknown source schema")
    doc["schema_version"] = "0.2"
    project = doc.get("project")
    presentation = doc.get("presentation")
    if not isinstance(project, dict) or not isinstance(presentation, dict) or not isinstance(presentation.get("slides"), list):
        _fail("presentation.slides", "expected a prototype report and slide array")
    if "reading_mode" in project:
        _put(doc.setdefault("body", {}), "reading_mode", project.pop("reading_mode"), "body")
    for i, group in enumerate(project.get("research_map", {}).get("groups", [])):
        _local(group, "title", f"project.research_map.groups[{i}]")
    sections, owners, body = set(), {}, {}
    for i, section in enumerate(doc.get("sections", [])):
        if not isinstance(section, dict) or not section.get("id"):
            _fail(f"sections[{i}].id", "give the original body anchor explicitly")
        sections.add(section["id"])
        for j, component in enumerate(section.get("components", [])):
            path = f"sections[{i}].components[{j}]"
            if not isinstance(component, dict) or not component.get("id") or "type" not in component:
                _fail(path, "explicit component ID and type are required")
            cid = component["id"]
            if cid in body:
                _fail(path, "duplicate body component ID")
            owners[cid], body[cid] = section["id"], component
            _local(component, "alt", path)
            if "image_en" in component:
                _image(component, component.pop("image_en"), path + ".image_en")

    # Construct all targets before resolving forward case references.
    candidates = defaultdict(list)
    for i, page in enumerate(presentation["slides"]):
        path = f"presentation.slides[{i}]"
        if not isinstance(page, dict):
            _fail(path, "expected a slide table")
        figure = page.get("figure")
        if "id" not in page:
            if not isinstance(figure, str) or not figure:
                _fail(path, "missing stable figure; supply a slide ID")
            page["id"] = "slide-" + figure
        if not isinstance(page["id"], str):
            _fail(path + ".id", "expected a string")
        if figure is not None:
            if not isinstance(figure, str):
                _fail(path + ".figure", "expected a string")
            candidates[figure].append(page["id"])
    for i, page in enumerate(presentation["slides"]):
        path = f"presentation.slides[{i}]"
        if "id" not in spec["presentation"]["slides"][i] and len(candidates[page["figure"]]) != 1:
            _fail(path + ".id", f"multiple slides use this figure; set IDs: {candidates[page['figure']]!r}")
        _page(page, path, candidates, sections, body, owners, presentation)
    if "delivery" in doc:
        _delivery(doc["delivery"], body)
    validate_extensions(doc)
    return doc
