"""Closed, versioned extensions to the existing report vocabulary.

The field descriptions below are shared by schema export and by the offline
validator. Cross-references are checked on the source and again per edition.
"""
from __future__ import annotations

import math
import re
from copy import deepcopy
from typing import Any

from .editions import project
from .views import build_views

Doc = dict[str, Any]


def _obj(required: str = "", **fields: Doc) -> Doc:
    result = {"type": "object", "properties": fields, "additionalProperties": False}
    if required:
        result["required"] = required.split()
    return result


def _array(item: Doc, **bounds: Any) -> Doc:
    return {"type": "array", "items": item, **bounds}


def _enum(*choices: str) -> Doc:
    return {"type": "string", "enum": list(choices)}


def _unique(item: Doc, **opts: Any) -> Doc:
    return _array(item, minItems=1, uniqueItems=True, **opts)


TEXT = {"type": "string", "pattern": r"\S"}
ID = {"type": "string", "pattern": r"^[A-Za-z][A-Za-z0-9_.-]*$"}
BOOL = {"type": "boolean"}
NUM = {"type": "number"}
TRANSLATIONS = {"type": "object", "additionalProperties": TEXT, "minProperties": 1}
LOCAL = {"anyOf": [TEXT, TRANSLATIONS]}
CELL = {"anyOf": [TEXT, TRANSLATIONS, NUM]}
EDITION = _enum("main", "full")
IDS = _unique(ID)
LANGUAGES = _unique(TEXT)
LINK = _obj("label", section=ID, component=ID, label=LOCAL)
LINK["oneOf"] = [{"required": ["section"]}, {"required": ["component"]}]
LINKS = {"links": _array(LINK), "citations": IDS}
METRIC = _obj(
    "label unit direction range denominator source",
    label=LOCAL, value=NUM, missing={"const": True}, unit=LOCAL, denominator=CELL,
    direction=_enum("higher", "lower", "neutral", "target"), range=LOCAL, source=LOCAL,
)
METRIC["oneOf"] = [{"required": ["value"]}, {"required": ["missing"]}]
COLUMN = _obj("key label", key=TEXT, label=LOCAL, unit=LOCAL, description=LOCAL, baseline=LOCAL)
COMPONENT_EXTRAS = {
    "plot_card": {"image_by_language": TRANSLATIONS, "alt": LOCAL},
    "table_preview": {"columns": _unique(COLUMN)},
    "native_subreport": {"detail_id": ID, "detail_languages": LANGUAGES, "editions": _unique(EDITION)},
    "structure_viewer": {"metrics": _array(METRIC)},
}
CHAPTER = _obj(number=TEXT, label=LOCAL)
GROUP = _obj("id title sections", id=ID, title=LOCAL, sections=IDS,
             question=LOCAL, agenda_label=LOCAL,
             chapters={"type": "object", "propertyNames": ID, "additionalProperties": CHAPTER})
MAP = _obj("groups", title=LOCAL, groups=_array(GROUP))
FIGURE = _obj(label=LOCAL, viewbox=_array(NUM, minItems=4, maxItems=4))
SLIDE = _obj(
    "id", id=ID, kind=_enum("content", "cover", "agenda", "end", "chapter", "overview"),
    layout=_enum("single", "pair", "figure_table", "models"), title=LOCAL, summary=LOCAL,
    summary_short=LOCAL, reader_section=ID, reader_component=ID, components=_unique(ID, maxItems=4),
    target_slide=ID, figures=_array(FIGURE, minItems=1, maxItems=2), figure_legend=LOCAL,
    artwork=TEXT, artwork_alt=LOCAL, citations=IDS, row_key=TEXT, row_ids=_unique(TEXT),
    columns=_unique(LOCAL), rows=_array(_array(CELL, minItems=1), minItems=1), table_note=LOCAL,
    rows_layout=_enum("strip", "table"), overview=_array(LOCAL, minItems=1),
    chapter_label=LOCAL, agenda_title=LOCAL, chapter_intro=BOOL, front_matter=BOOL,
)
SLIDE["allOf"] = [
    {"not": {"required": ["front_matter", "chapter_intro"],
             "properties": {"front_matter": {"const": True}, "chapter_intro": {"const": True}}}},
    {"if": {"required": ["front_matter"]},
     "then": {"properties": {"kind": {"const": "content"}}}},
    {"if": {"properties": {"kind": {"const": "content"}}},
     "then": {"required": ["title", "summary", "reader_section", "components"]}},
    {"if": {"required": ["kind"], "properties": {"kind": _enum("chapter", "overview")}},
     "then": {"required": ["reader_section"]}},
]
SLIDE["dependentRequired"] = {"artwork": ["artwork_alt"], "artwork_alt": ["artwork"]}
DECK = _obj("id title slides", id=ID, title=LOCAL, slides=IDS,
            entries={"type": "object", "propertyNames": ID, "additionalProperties": ID})
PRESENTATION = _obj(
    "slides", slides=_array(SLIDE, minItems=1), decks=_array(DECK, minItems=1),
    default_deck=ID, resources=_array({"$ref": "#/$defs/structure_viewer"}),
)
SOURCE = _obj(
    "component role package_id path", component=ID, role=_enum("exact", "data", "prior"),
    package_id=TEXT, path=TEXT, language=TEXT, embed_download=BOOL, source=TEXT, asset=TEXT,
    prior_package_id=TEXT, note=LOCAL, report_id=ID, editions=_unique(EDITION),
)
SOURCE["allOf"] = [
    {"if": {"properties": {"role": {"const": "exact"}}}, "then": {"required": ["asset"]}},
    {"if": {"properties": {"role": {"const": "prior"}}}, "then": {"required": ["prior_package_id"]}},
    {"if": {"required": ["embed_download"], "properties": {"embed_download": {"const": True}}},
     "then": {"required": ["source"]}},
]
PALETTE_COLOR = {"type": "string", "pattern": "^#[0-9a-fA-F]{6}$", "maxLength": 7}
PALETTE_FIELDS = ("primary", "accent", "background", "surface")
PALETTE_OVERRIDES = _obj(**{name: PALETTE_COLOR for name in PALETTE_FIELDS})
PALETTE_OVERRIDES["minProperties"] = 1
THEME = _obj(
    preset=_enum("classic", "academic", "delivery", "minimal", "editorial"),
    mode=_enum("light", "dark", "system"),
    palette={**_enum("taffish", "teal", "custom"), "default": "taffish"},
    light=PALETTE_OVERRIDES, dark=PALETTE_OVERRIDES,
)
_HAS_COLORS = {"anyOf": [{"required": ["light"]}, {"required": ["dark"]}]}
THEME.update({"if": {"required": ["palette"], "properties": {"palette": {"const": "custom"}}},
              "then": _HAS_COLORS, "else": {"not": _HAS_COLORS}})
ROOT = {
    "body": _obj(section_style=_enum("cards", "hierarchical"), reading_mode=_enum("normal", "compact")),
    "theme": THEME,
    "assets": _obj(sharing=_enum("off", "document", "native")),
    "brand": _obj(short_name=LOCAL, logo_dark=TEXT, logo_light=TEXT, footer=LOCAL),
    "references": _array(_obj("id text", id=ID, text=LOCAL, number={"type": "integer", "minimum": 1})),
    "legends": _array(_obj("key label", key=ID, label=LOCAL,
                           color={"type": "string", "pattern": "^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$"},
                           shape=_enum("circle", "square", "triangle", "diamond", "line"),
                           line=_enum("solid", "dashed", "dotted"), missing=LOCAL)),
    "editions": _obj("build", build=_unique(EDITION), title_suffix=_obj(main=LOCAL, full=LOCAL),
                     notices=_array(_obj("edition target text", edition=EDITION, target=ID, text=LOCAL))),
    "delivery": _obj("mode sources", mode=_enum("package_paths"), sources=_array(SOURCE), configuration_path=TEXT),
    "presentation": PRESENTATION,
}


def _extra(ctype: str) -> Doc:
    if ctype.endswith("_collection"):
        return {}
    return {**LINKS, "legend": IDS, **COMPONENT_EXTRAS.get(ctype, {})}


def component_fields(ctype: str) -> set[str]:
    return set(_extra(ctype))


def extend_schema(schema: Doc, version: str) -> Doc:
    """Extend a freshly generated schema; never mutate the v0.1 registry."""
    if version != "0.2":
        return schema
    schema = deepcopy(schema)
    schema["required"].append("schema_version")
    schema["additionalProperties"] = False
    props = schema["properties"]
    props.update(ROOT, schema_version={"const": "0.2"}, languages=LANGUAGES)
    props["project"]["properties"]["research_map"] = MAP
    props["project"]["additionalProperties"] = False
    defs = schema["$defs"]
    for name in ("noteI18nText", "noteI18nList"):
        defs[name].pop("required", None)
        defs[name]["minProperties"] = 1
    for name, item in defs.items():
        if name != "section" and item.get("properties", {}).get("type", {}).get("const") != name:
            continue
        fields = item["properties"]
        fields.update(LINKS if name == "section" else _extra(name))
        fields["id"] = ID
        if "id" not in item["required"] and not name.endswith("_collection"):
            item["required"].append("id")
        item["additionalProperties"] = False
        if name == "plot_card":
            item["required"] = [f for f in item["required"] if f != "image"]
            item["oneOf"] = [{"required": ["image"]}, {"required": ["image_by_language"]}]
            item["dependentRequired"] = {"image_by_language": ["alt"]}
        elif name == "structure_viewer":
            item["anyOf"] = [{"required": ["pdb"]}, {"required": ["models"]}]
    return deepcopy(schema)



def _error(path: str, message: str) -> None:
    raise ValueError(f"E_SPEC {path}: {message}")


def _shape(value: Any, rule: Doc, path: str, languages: list[str]) -> None:
    """Validate primitive types and closed extension records (no external resolver)."""
    if rule is LOCAL or rule is CELL:
        if rule is CELL and type(value) in (int, float):
            return
        rule = TRANSLATIONS if isinstance(value, dict) else TEXT
    if rule is TRANSLATIONS and isinstance(value, dict):
        for lang in languages:
            if lang not in value:
                _error(f"{path}.{lang}", "missing declared language")
    if "const" in rule and (value != rule["const"] or type(value) is not type(rule["const"])):
        _error(path, f"expected {rule['const']!r}")
    expected = rule.get("type")
    if not expected:
        return  # references to existing v0.1 types have their own validators
    actual = {str: "string", int: "integer", float: "number", bool: "boolean",
              list: "array", dict: "object"}.get(type(value))
    if actual != expected and not (expected == "number" and actual == "integer"):
        _error(path, f"expected {expected}")
    if "enum" in rule and value not in rule["enum"]:
        _error(path, f"expected one of {rule['enum']}")
    if expected == "string" and "pattern" in rule:
        if not re.search(rule["pattern"], value) or (rule["pattern"].startswith("^") and value.endswith("\n")):
            _error(path, f"invalid value; expected {rule['pattern']}")
    if expected in ("integer", "number"):
        if value < rule.get("minimum", -math.inf) or value > rule.get("maximum", math.inf):
            _error(path, "number outside supported range")
    elif expected == "array":
        if not rule.get("minItems", 0) <= len(value) <= rule.get("maxItems", math.inf):
            _error(path, "invalid number of entries")
        seen = set()
        for i, entry in enumerate(value):
            sub = f"{path}[{i}]"
            _shape(entry, rule["items"], sub, languages)
            if rule.get("uniqueItems"):
                token = tuple(sorted(entry.items())) if isinstance(entry, dict) else entry
                if rule is COMPONENT_EXTRAS["table_preview"]["columns"]:
                    token = entry["key"]
                if token in seen:
                    _error(sub, f"duplicate {token!r}")
                seen.add(token)
    elif expected == "object":
        if len(value) < rule.get("minProperties", 0):
            _error(path, "expected a nonempty table")
        for field in rule.get("required", []):
            if field not in value:
                _error(path + "." + field, "required field")
        for field, nested in value.items():
            sub = path + "." + field
            if "propertyNames" in rule:
                _shape(field, rule["propertyNames"], sub, languages)
            child = rule.get("properties", {}).get(field, rule.get("additionalProperties", True))
            if child is False:
                _error(sub, "unknown field")
            if isinstance(child, dict):
                _shape(nested, child, sub, languages)
        if rule is THEME:
            overrides = value.keys() & {"light", "dark"}
            if value.get("palette") == "custom":
                if not overrides:
                    _error(path, "custom palette requires at least one light or dark color")
            elif overrides:
                _error(path + "." + sorted(overrides)[0], "color overrides require palette=custom")
        if rule is LINK and len(value.keys() & {"component", "section"}) != 1:
            _error(path, "require exactly one component or section target")
        if rule is METRIC:
            if ("value" in value) == ("missing" in value):
                _error(path, "require value or missing=true, never both")
            if type(value["denominator"]) in (int, float) and value["denominator"] <= 0:
                _error(path + ".denominator", "must be positive")
        if rule is SOURCE:
            if value["role"] == "exact" and not value.get("asset"):
                _error(path + ".asset", "exact requires an asset key")
            if value["role"] == "prior" and not value.get("prior_package_id"):
                _error(path + ".prior_package_id", "prior requires the original package ID")
            if value.get("embed_download") and "source" not in value:
                _error(path + ".source", "embed_download requires explicit download authorization and source")
            if value.get("language") not in (None, "shared", *languages):
                _error(path + ".language", "expected shared or a declared language")
            _relative(value["path"], path + ".path")


def validate_theme(theme: Doc) -> None:
    """Apply the same closed vocabulary before generating CSS or inspecting embedded views."""
    _shape(theme, THEME, "theme", [])


def _relative(value: str, path: str) -> None:
    if (re.search(r"[\\:\x00-\x1f\x7f]", value) or value != value.strip()
            or any(part in (".", "..", "") for part in value.split("/"))):
        _error(path, "expected unambiguous root-relative path")


def _walk_values(value: Any, path: str) -> None:
    if isinstance(value, dict):
        for name, child in value.items():
            _walk_values(child, f"{path}.{name}")
    elif isinstance(value, list):
        for i, child in enumerate(value):
            _walk_values(child, f"{path}[{i}]")
    elif value is None or (isinstance(value, float) and not math.isfinite(value)):
        _error(path, "null and non-finite numbers are unsupported")


def _distinct(records: list[Doc], path: str, key: str = "id") -> set:
    seen = set()
    for i, item in enumerate(records):
        if key in item:
            if item[key] in seen:
                _error(f"{path}[{i}].{key}", f"duplicate {item[key]!r}")
            seen.add(item[key])
    return seen


def _components(spec: Doc):
    for section in spec["sections"]:
        yield from section.get("components", [])


def _body(spec: Doc):
    for section in spec["sections"]:
        yield section
        yield from section.get("components", [])


def referenced_components(spec: Doc) -> set[str]:
    """Explicit addresses that must not depend on a collection row's filename."""
    result = {link["component"] for item in _body(spec) for link in item.get("links", []) if "component" in link}
    result.update(s["component"] for s in spec.get("delivery", {}).get("sources", []))
    result.update(n["target"] for n in spec.get("editions", {}).get("notices", []))
    for page in spec.get("presentation", {}).get("slides", []):
        result.update(page.get("components", []))
        if "reader_component" in page:
            result.add(page["reader_component"])
    return result


def _hierarchy(doc: Doc) -> None:
    top = set()
    stack = []
    hierarchical = doc.get("body", {}).get("section_style") == "hierarchical"
    for section in doc["sections"]:
        parent = section.get("toc", {}).get("parent")
        if not parent:
            top.add(section["id"])
            stack.clear()
        elif hierarchical:
            if parent not in stack:
                _error(section["id"], "parent must precede contiguous children; use body.section_style=cards")
            del stack[stack.index(parent) + 1:]
            if len(stack) >= 5:
                _error(section["id"], "depth exceeds five; use body.section_style=cards")
        stack.append(section["id"])
    groups = doc["project"].get("research_map", {}).get("groups", [])
    _distinct(groups, "project.research_map.groups")
    for i, group in enumerate(groups):
        for sid in group.get("chapters", {}):
            if sid not in group["sections"]:
                _error(f"project.research_map.groups[{i}].chapters.{sid}", "not in this group's sections")
        for sid in group["sections"]:
            if sid not in top:
                _error(f"project.research_map.groups[{i}].sections", f"{sid!r} is not a top-level section")


def _body_refs(doc: Doc, deferred: dict[str, str]) -> None:
    sections = {s["id"] for s in doc["sections"]}
    components = {c["id"] for c in _components(doc) if not c["type"].endswith("_collection")} | deferred.keys()
    legends = {item["key"] for item in doc.get("legends", [])}
    for item in _body(doc):
        for link in item.get("links", []):
            key = "section" if "section" in link else "component"
            if link[key] not in (sections if key == "section" else components):
                _error(item["id"] + ".links", f"unknown {key} {link[key]!r}")
        for key in item.get("legend", []):
            if key not in legends:
                _error(item["id"] + ".legend", f"unknown legend {key!r}")
    for i, src in enumerate(doc.get("delivery", {}).get("sources", [])):
        if src["component"] not in components:
            _error(f"delivery.sources[{i}].component", f"unavailable component {src['component']!r}")


def _legacy(spec: Doc) -> None:
    def reject(node: Doc, names: set[str], path: str) -> None:
        for field in sorted(node.keys() & names):
            _error(f"{path}.{field}", 'requires schema_version="0.2" or migrate --from presentation-prototype')
    reject(spec, set(ROOT), "report")
    reject(spec["project"], {"research_map", "reading_mode"}, "project")
    for section in spec["sections"]:
        reject(section, set(LINKS), "section")
        for item in section.get("components", []):
            reject(item, component_fields(item["type"]), f"component {item.get('id', item['type'])}")



def _component(item: Doc, path: str, definitions: Doc, languages: list[str]) -> None:
    ctype = item.get("type")
    if not isinstance(ctype, str) or ctype not in definitions:
        _error(path + ".type", "unknown component")
    fields = definitions[ctype]["properties"]
    required = "" if ctype.endswith("_collection") else "id"
    rule = _obj(required, **{**fields, **_extra(ctype), "id": ID})
    _shape(item, rule, path, languages)
    if ctype == "plot_card":
        if ("image_by_language" in item) == ("image" in item):
            _error(path, "require image or image_by_language, never both")
        if "image_by_language" in item:
            if "alt" not in item or set(item["image_by_language"]) != set(languages):
                _error(path + ".image_by_language", "requires exactly the declared languages and alt")
            for lang, image in item["image_by_language"].items():
                _relative(image, path + ".image_by_language." + lang)
    if item.get("id_prefix"):
        _shape(item["id_prefix"], ID, path + ".id_prefix", languages)


def _editions(doc: Doc) -> list[str | None]:
    config = doc.get("editions", {})
    allowed = config.get("build", [])
    declared = [*config.get("title_suffix", {})]
    declared.extend(n["edition"] for n in config.get("notices", []))
    for item in [*_components(doc), *doc.get("delivery", {}).get("sources", [])]:
        declared.extend(item.get("editions", []))
    for edition in declared:
        if edition not in allowed:
            _error("editions.build", f"undeclared edition {edition!r}")
    return allowed or [None]


def validate_extensions(spec: Doc, resolved: bool = False) -> None:
    """Called after base structural and TOC checks; no filesystem access."""
    version = spec.get("schema_version", "0.1")
    if version == "0.1":
        _legacy(spec)
        return
    if version != "0.2":
        _error("schema_version", "expected 0.1 or 0.2")

    # Use the existing registry as the source of inherited fields and types.
    from .cli import report_json_schema
    from .components.structure import validate_structure_component
    base = report_json_schema()
    definitions = base["$defs"]
    _walk_values(spec, "report")
    languages = spec.get("languages", ["en", "zh"])
    fields = {**base["properties"], **ROOT, "languages": LANGUAGES}
    fields["project"] = _obj("title", **{**fields["project"]["properties"], "research_map": MAP})
    _shape(spec, _obj(**fields), "report", languages)
    if "configuration_path" in spec.get("delivery", {}):
        _relative(spec["delivery"]["configuration_path"], "delivery.configuration_path")
    if spec.get("language_default", "zh") not in languages:
        _error("language_default", "must be a declared language")

    section_fields = {**definitions["section"]["properties"], **LINKS, "id": ID}
    for i, section in enumerate(spec["sections"]):
        path = f"sections[{i}]"
        _shape(section, _obj("id title", **section_fields), path, languages)
        for j, item in enumerate(section.get("components", [])):
            _component(item, f"{path}.components[{j}]", definitions, languages)
    _hierarchy(spec)
    resources = spec.get("presentation", {}).get("resources", [])
    for i, item in enumerate(resources):
        path = f"presentation.resources[{i}]"
        if not isinstance(item, dict) or item.get("type") != "structure_viewer":
            _error(path, "expected a structure_viewer")
        _component(item, path, definitions, languages)
        validate_structure_component(item, path)
    seen = _distinct([*_body(spec), *resources], "body and presentation resources")
    for cid in seen:
        if "presentation" in spec and cid.startswith("trr-presentation-"):
            _error(cid, "reserved trr-presentation- prefix")
        if "references" in spec and cid.startswith("trr-reference-"):
            _error(cid, "reserved trr-reference- prefix")
    _distinct(spec.get("references", []), "references")
    _distinct(spec.get("references", []), "references", "number")
    _distinct(spec.get("legends", []), "legends", "key")
    details = {}
    for item in _components(spec):
        if "detail_id" in item:
            key = item["detail_id"]
            langs = item.get("detail_languages", languages)
            if details.setdefault(key, langs) != langs:
                _error(item["id"] + ".detail_languages", f"inconsistent languages for detail {key!r}")

    deferred = {}
    if not resolved:
        for section in spec["sections"]:
            for item in section.get("components", []):
                if item["type"].endswith("_collection") and item.get("id_prefix"):
                    prefix = item["id_prefix"] + "-"
                    for cid in referenced_components(spec) - seen:
                        if cid.startswith(prefix):
                            deferred[cid] = section["id"]
    for edition in _editions(spec):
        try:
            effective = project(spec, edition)
            _body_refs(effective, deferred)
            build_views(effective, deferred=deferred)
        except ValueError as exc:
            if edition is None:
                raise
            raise ValueError(f"edition {edition}: {exc}") from exc
