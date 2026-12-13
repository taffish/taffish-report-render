"""Shared resolution and projection used by the CLI and library entry points."""
from . import cli, editions, views
from .palette import effective_theme


def normalize(spec, root):
    cli.validate_spec(spec)
    doc = cli.normalize_spec(spec, root=root)
    cli.validate_spec(doc, allow_collections=root is None)
    return doc


def resolve(spec, root, edition=None):
    return editions.project(normalize(spec, root), edition)


def view_index(doc, edition, inventory):
    return {
        "protocol": 1, "edition": edition, "languages": doc["languages"],
        "theme": effective_theme(doc),
        "language_default": doc["language_default"], "details": inventory,
        "sections": [s["id"] for s in doc["sections"]],
        "components": [{"id": c["id"], "section": s["id"], "type": c["type"],
                        "variants": list(c.get("image_by_language", {}))}
                       for s in doc["sections"] for c in s.get("components", [])],
        "presentation": views.build_views(doc),
    }


def preflight(doc, root):
    from . import details, evidence, presentation
    results = {}
    for edition in doc.get("editions", {}).get("build", [None]):
        part = editions.project(doc, edition)
        if root is None:
            results[edition or "single"] = {"deferred":["assets", "collections", "details"],
                                            "sections":[s["id"] for s in part["sections"]]}
            continue
        try:
            report_entries = []
            for item in [c for s in part["sections"] for c in s["components"]] + part.get("presentation", {}).get("resources", []):
                for _, rel in cli.component_path_values(item):
                    if not cli.resolve_path(root, rel).is_file():
                        raise ValueError(f"{item['id']}: not a file: {rel}")
                if item["type"] == "native_subreport" and item.get("embed_policy") != "never":
                    path = cli.resolve_path(root, item["path"])
                    report_entries.append({"id":item["id"], "html":path.read_text(encoding="utf-8", errors="replace")})
            payloads, _ = details.payloads(report_entries, "off", part)
            index = view_index(part, edition, details.inventory_entries(payloads))
            presentation.project(part, index["presentation"], root)
            index["delivery"] = evidence.delivery(part, root)
            index["overrides"] = [item for item in doc.get("editions", {}).get("notices", [])
                                  if item["edition"] == edition]
            results[edition or "single"] = index
        except (OSError, cli.RenderError, ValueError, KeyError, TypeError) as exc:
            raise cli.RenderError(f"E_PREFLIGHT edition={edition or 'single'}: {exc}") from exc
    return results
