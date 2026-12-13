"""TOML encoder for the renderer's JSON-compatible data model.

Keep human-editable array tables and dotted labels, including legacy TOC
fields. Never stringify nested tables, drop extension keys or coerce null.
"""
from __future__ import annotations

import json
import math
import re
import tomllib
from typing import Any


def _quote(value: str) -> str:
    return json.dumps(value, ensure_ascii=False).replace("\x7f", "\\u007f")


def _key(key: str) -> str:
    return key if re.fullmatch("[A-Za-z0-9_-]+", key) else _quote(key)


def _literal(value: Any, path: str) -> str:
    if isinstance(value, str):
        return _quote(value)
    if isinstance(value, bool):
        return str(value).lower()
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float) and math.isfinite(value):
        return repr(value)
    if isinstance(value, list):
        return "[" + ", ".join(_literal(item, f"{path}[{i}]") for i, item in enumerate(value)) + "]"
    if isinstance(value, dict):
        pairs = (f"{_key(k)} = {_literal(v, path + '.' + k)}" for k, v in value.items())
        return "{" + ", ".join(pairs) + "}"
    raise ValueError(f"E_TOML_VALUE {path}: cannot encode {value!r} as a TOML value")


def _table(lines: list[str], item: dict, path: str = "") -> None:
    # Parent scalars must precede all child tables: once a new header has
    # appeared, further bare keys would silently attach to the wrong parent.
    children = []
    for name, value in item.items():
        key = _key(name)
        full = f"{path}.{key}" if path else key
        if isinstance(value, list) and value and all(isinstance(v, dict) for v in value):
            children.extend((f"[[{full}]]", full, row) for row in value)
        elif isinstance(value, dict) and (not path or any(isinstance(v, (dict, list)) for v in value.values())):
            children.append((f"[{full}]", full, value))
        elif isinstance(value, dict) and value:
            for field, text in value.items():
                lines.append(f"{key}.{_key(field)} = {_literal(text, full + '.' + field)}")
        else:
            lines.append(f"{key} = {_literal(value, full)}")
    for header, full, child in children:
        lines.extend(("", header))
        _table(lines, child, full)


def dump_toml_spec(manifest: dict[str, Any]) -> str:
    lines: list[str] = []
    _table(lines, manifest)
    result = "\n".join(lines).lstrip("\n") + "\n"
    # Structural self-check catches implicit TOML table/array reassociation;
    # compare canonical JSON to distinguish true, 1 and 1.0.
    if json.dumps(tomllib.loads(result), sort_keys=True) != json.dumps(manifest, sort_keys=True):
        raise ValueError("E_TOML_ROUNDTRIP: encoded data differs from the source")
    return result
