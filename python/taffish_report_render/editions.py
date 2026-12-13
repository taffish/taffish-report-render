"""Project one replayable edition. Never alter the shared source or generate artifacts."""

from __future__ import annotations

from copy import deepcopy
from typing import Any, Iterable

Doc = dict[str, Any]


def _nodes(doc: Doc) -> Iterable[Doc]:
    for section in doc["sections"]:
        yield section
        yield from section.get("components", [])
    yield from doc.get("presentation", {}).get("resources", [])
    yield from doc.get("presentation", {}).get("slides", [])


def _number_references(doc: Doc) -> None:
    """Reserve authored numbers first. Common text always precedes restricted details."""
    refs = {r["id"]: r for r in doc.get("references", [])}
    occupied = {r["number"] for r in refs.values() if "number" in r}
    number = 1
    shared = []
    dedicated = []
    for node in _nodes(doc):
        (dedicated if "editions" in node else shared).append(node)
    dedicated.sort(key=lambda node: (node.get("detail_id", ""), node["id"]))
    for node in shared + dedicated:
        for rid in node.get("citations", []):
            if rid not in refs:
                raise ValueError(f"E_REFERENCE {node['id']}.citations: unknown reference {rid!r}")
            if "number" not in refs[rid]:
                while number in occupied:
                    number += 1
                refs[rid]["number"] = number
                number += 1


def _append(node: Doc, key: str, text: Any, languages: list[str], sep: str) -> None:
    original = node.get(key)
    if not original:
        node[key] = text
        return
    def local(value: Any, lang: str) -> str:
        return value.get(lang, "") if isinstance(value, dict) else value

    node[key] = {lang: sep.join(filter(None, [local(original, lang), local(text, lang)]))
                 for lang in languages}


def _select(items: list[Doc], edition: str) -> list[Doc]:
    return [item for item in items if edition in item.pop("editions", [edition])]


def project(doc: Doc, edition: str | None) -> Doc:
    effective = deepcopy(doc)
    config = effective.pop("editions", None)
    if (config is None and edition is not None) or (config and edition not in config["build"]):
        raise ValueError(f"E_EDITION undeclared edition {edition!r}; see editions.build")
    if effective.get("schema_version") != "0.2":
        return effective
    _number_references(effective)
    if config:
        languages = effective.get("languages", ["en", "zh"])
        suffix = config.get("title_suffix", {}).get(edition)
        if suffix:
            _append(effective["project"], "title", suffix, languages, " ")
        delivery = effective.get("delivery", {})
        if "sources" in delivery:
            delivery["sources"] = _select(delivery["sources"], edition)
        targets = {}
        for section in effective["sections"]:
            targets[section["id"]] = section
            if "components" in section:
                section["components"] = _select(section["components"], edition)
                targets.update({c["id"]: c for c in section["components"]})
        for i, notice in enumerate(config.get("notices", [])):
            if notice["edition"] != edition:
                continue
            target = notice["target"]
            if target not in targets:
                raise ValueError(f"E_EDITION editions.notices[{i}].target: {target!r} absent from {edition}")
            _append(targets[target], "note", notice["text"], languages, "\n")

    if "references" in effective:
        cited = {r for node in _nodes(effective) for r in node.get("citations", [])}
        effective["references"] = sorted(
            (r for r in effective["references"] if r["id"] in cited), key=lambda r: r["number"])
    if "legends" in effective:
        keys = {key for node in _nodes(effective) for key in node.get("legend", [])}
        effective["legends"] = [item for item in effective["legends"] if item["key"] in keys]
    return effective
