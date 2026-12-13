"""Separate render inputs from statements about a delivery package."""
from collections import defaultdict
from pathlib import Path
from . import cli

DOWNLOAD_TYPES = {".csv", ".tsv", ".json", ".txt", ".pdb", ".cif", ".fasta", ".fa",
                  ".png", ".jpg", ".jpeg", ".webp", ".svg", ".pdf"}
MAX_DOWNLOAD = 20_000_000


def digest(path):
    return cli.sha256_bytes(path.read_bytes())


def delivery(doc, root, ctx=None):
    owners = {c["id"]: c for s in doc["sections"] for c in s.get("components", [])}
    records = []
    for i, source in enumerate(doc.get("delivery", {}).get("sources", [])):
        row = dict(source, status="unverified")
        owner = owners[source["component"]]
        label = f"E_SOURCE delivery.sources[{i}]"
        lang = source.get("language")
        if lang and lang != "shared" and lang not in doc["languages"]:
            raise ValueError(f"{label}.language: undeclared language")
        if source["role"] == "exact":
            fields = dict(cli.component_path_values(owner))
            key = source["asset"]
            if key == "image" and owner.get("image_by_language"):
                key = f"image_by_language.{lang}"
            if key not in fields:
                raise ValueError(f"{label}.asset: no such source asset {key}")
            if root:
                row["expected_sha256"] = digest(cli.resolve_path(root, fields[key]))
        if source.get("source") and root:
            rel = source["source"]
            path = cli.resolve_path(root, rel)
            if source.get("embed_download"):
                if path.suffix.lower() not in DOWNLOAD_TYPES or path.suffix.lower() != Path(source["path"]).suffix.lower():
                    raise ValueError(f"{label}.source: unsupported download type or renamed extension")
                if not 0 < path.stat().st_size <= MAX_DOWNLOAD:
                    raise ValueError(f"{label}.source: empty or oversized download")
                if ctx:
                    cli.record_asset(ctx, "download", owner["id"], rel, path)
            sha = digest(path)
            if row.setdefault("expected_sha256", sha) != sha:
                raise ValueError(f"{label}: exact source digest mismatch")
        records.append(row)
    return records


def relations(doc, ctx, payloads, slides):
    runtime = []
    by_component = defaultdict(list)
    for page in slides.get("slides", []):
        for component in page.get("components", []):
            by_component[component].append(page["id"])
    variants = {(c["id"], path):lang for s in doc["sections"] for c in s.get("components", [])
                for lang, path in c.get("image_by_language", {}).items()}
    for i, asset in enumerate(ctx.assets):
        uid = asset.component_id
        runtime.append(dict(id=f"asset-{i+1}", **vars(asset), mime=cli.mime_type_for_path(Path(asset.path)),
                            language=variants.get((uid, asset.path)), consumers=[uid, *by_component[uid]],
                            display_sha256=asset.sha256, transform="source"))
    for slide in slides.get("slides", []):
        for position, figure in enumerate(slide.get("figures", [])):
            if "viewbox" not in figure:
                continue
            from base64 import b64decode
            for lang, uri in figure["images"].items():
                uid = slide["components"][position]
                original = next(row for row in runtime if row["component_id"] == uid
                                and row["kind"] == "image" and row["language"] in (None, lang))
                raw = b64decode(uri.split(",", 1)[1], validate=True)
                runtime.append(dict(original, id=f"asset-{len(runtime)+1}", consumers=[slide["id"]],
                                    language=lang, display_sha256=cli.sha256_bytes(raw),
                                    display_bytes=len(raw), transform={"viewbox":figure["viewbox"]}))
    return {"protocol": 1, "edition": ctx.edition, "runtime":runtime, "delivery":ctx.delivery,
            "sharing":doc.get("assets", {}).get("sharing","document"),
            "details":[{k:v for k,v in e.items() if k != "children"} for e in payloads]}
