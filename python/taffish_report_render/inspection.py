"""Independently verify standalone HTML and its optional sibling evidence."""
import json
from pathlib import Path
import re

from . import cli, details
from .evidence import digest
from .palette import custom_palette_css

SEAL = re.compile(r'<!--trr-v1:([0-9a-f]{64})-->\n\Z')
BASE = {"report.normalized.json", "report.manifest.json", "report_files.tsv", "report_layouts.tsv",
        "report_toc.json", "embedded_html_reports.tsv", "report_template_version.txt",
        "report_views.json", "report_relations.json"}


def seal(html):
    return html + "<!--trr-v1:" + cli.sha256_bytes(html.encode()) + "-->\n"


def _read(html, name):
    tag = f'<script type="application/json" id="{name}">'
    if html.count(tag) != 1:
        raise ValueError(f"E_HTML expected exactly one {name}")
    return json.loads(html.partition(tag)[2].partition("</script>")[0])


def _inspect_theme(body, index):
    root = re.search(r"<html\b([^>]*)>", body, flags=re.I)
    attrs = root[1] if root else ""
    if "theme" not in index and cli.attr_value(attrs, "data-palette") is None:
        return  # Earlier schema 0.2 documents have neither field.
    theme = index.get("theme")
    if not isinstance(theme, dict) or not {"palette", "preset", "mode"} <= theme.keys():
        raise ValueError("E_HTML missing theme metadata")
    styles = custom_palette_css(theme)
    expected = {"data-palette": theme["palette"], "data-preset": theme["preset"],
                "data-theme-mode": theme["mode"], "data-theme": "dark" if theme["mode"] == "dark" else "light"}
    if any(cli.attr_value(attrs, name) != value for name, value in expected.items()):
        raise ValueError("E_HTML inconsistent theme settings")
    if styles and styles not in body.partition("<style>")[2].partition("</style>")[0]:
        raise ValueError("E_HTML missing or inconsistent custom palette")


def inspect(html):
    if not any(s in html for s in ('id="trr-views"', '<!--trr-v1:', 'data-trr-details=')):
        return {}
    match = SEAL.search(html)
    if not match or match[1] != cli.sha256_bytes(html[:match.start()].encode()):
        raise ValueError("E_HTML document checksum mismatch or missing seal")
    index = _read(html, "trr-views")
    relations = _read(html, "trr-relations")
    if index["protocol"] != 1 or relations["protocol"] != 1 or index["edition"] != relations["edition"]:
        raise ValueError("E_HTML inconsistent protocol/edition")
    body = re.sub(r"<script\b[^>]*>.*?</script>", "", html, flags=re.S | re.I)
    _inspect_theme(body, index)
    ids = re.findall(r'\sid="([^"]+)"', body)
    if len(ids) != len(set(ids)):
        raise ValueError("E_HTML duplicate DOM anchor")
    anchors = set(ids)
    components = {c["id"] for c in index["components"]}
    if (set(index["sections"]) | components) - anchors:
        raise ValueError("E_HTML missing reader anchor")
    pool = set(re.findall(r' data-trr-key="([^"]+)"', body))
    if set(re.findall(r' data-trr-src="([^"]+)"', body)) - pool:
        raise ValueError("E_HTML unresolved image pool reference")
    inventory = details.inventory(html)
    if inventory != index["details"]:
        raise ValueError("E_HTML inconsistent detail inventory")
    plan = index["presentation"]
    if plan:
        data = _read(html, "trr-presentation-data")
        if (data["decks"] != plan["decks"] or data["default_deck"] != plan["default_deck"]
                or len(data["slides"]) != len(plan["slides"])):
            raise ValueError("E_HTML deck or page mismatch")
        for actual, expected in zip(data["slides"], plan["slides"]):
            if any(actual.get(k) != v for k,v in expected.items() if k not in ("artwork", "figures")):
                raise ValueError("E_HTML slide does not match plan")
            if actual.get("reader_component") and actual["reader_component"] not in components:
                raise ValueError("E_HTML invalid slide return target")
        for item in data["components"].values():
            for uri in item.get("images", {}).values():
                if uri not in pool and not uri.startswith("data:image/"):
                    raise ValueError("E_HTML broken slide image")
    return dict(schema_version="0.2", edition=index["edition"], views=index, details=inventory,
                integrity="verified", logical_images=sum(c["type"] == "plot_card" for c in index["components"]),
                image_payloads=len({a["display_sha256"] for a in relations["runtime"] if a["kind"]=="image"}),
                presentation_references=sum(len(s.get("components", [])) for s in plan.get("slides", [])))


def build(out, ctx, spec_name):
    names = BASE | {out.name, spec_name}
    assets = Path(__file__).parent / "assets"
    return {"renderer_version":cli.__version__, "template_version":cli.TEMPLATE_VERSION,
            "protocol":1, "schema_version":"0.2", "edition":ctx.edition, "html":out.name,
            "files":{name:digest(out.parent/name) for name in sorted(names)},
            "scripts":{p.name:digest(p) for p in sorted(assets.iterdir()) if p.suffix in {".js",".css"}},
            "runtime_packs":{k:cli.sha256_bytes(v.encode()) for k,v in ctx.runtime_packs.items()}}


def read_build(folder, selected):
    path = folder / "report_build.json"
    if not path.exists():
        if (any((folder/n).exists() for n in ["report_views.json","report_relations.json","report.effective.json"])
                or any(b'<!--trr-v1:' in p.read_bytes()[-100:] for p in folder.glob("*.htm*")
                       if p.is_file() and not p.is_symlink())):
            raise ValueError("E_BUILD missing report_build.json")
        return {"integrity":"legacy-unverified"}
    if path.is_symlink():
        raise ValueError("E_BUILD symlink receipt")
    build_doc = json.loads(path.read_bytes())
    names = set(build_doc["files"])
    html_name = build_doc["html"]
    configs = {"report.effective.json"} if build_doc["edition"] else {"report.spec.json","report.spec.toml"}
    if (len(names & configs) != 1 or names != BASE | {html_name} | (names & configs)
            or (selected.is_file() and selected.suffix in {".html",".htm"} and selected.name != html_name)):
        raise ValueError("E_BUILD missing or foreign output")
    for name, sha in build_doc["files"].items():
        entry = folder/name
        if Path(name).name != name or entry.is_symlink() or not entry.is_file() or digest(entry) != sha:
            raise ValueError(f"E_BUILD mismatched or missing {name}")
    html = (folder / html_name).read_text(encoding="utf-8")
    summary = inspect(html)
    relations = _read(html,"trr-relations")
    if (summary["edition"] != build_doc["edition"] or
            summary["views"] != json.loads((folder/"report_views.json").read_bytes()) or
            relations != json.loads((folder/"report_relations.json").read_bytes())):
        raise ValueError("E_BUILD sidecars do not match standalone HTML")
    return dict(integrity="verified", build=build_doc, relations=relations, edition=summary["edition"])
