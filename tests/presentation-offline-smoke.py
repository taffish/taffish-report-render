"""Offline process contract; no source checkout, display or optional Python modules."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from smoke_support import run

renderer = os.environ.get("TAFFISH_REPORT_RENDER_BIN", "report-render")


def rr(*args):
    return run(renderer, *args, stage="presentation " + str(args[0])).stdout


def check(condition, reason):
    if not condition:
        raise SystemExit("PRESENTATION_SMOKE_FAILED " + reason)


with TemporaryDirectory() as base:
    from taffish_report_render.cli import mime_type_for_path
    check(mime_type_for_path(Path("model.PDB")) == "chemical/x-pdb", "structure MIME")
    root = Path(base) / "demo"
    spec = root / "report.toml"
    dest = Path(base) / "delivery"
    caps = json.loads(rr("capabilities", "--json"))
    check(caps["renderer_version"] == "0.5.0-r1" and "editions" in caps["features"], "identity")
    fields = json.loads(rr("schema", "--schema-version", "0.2"))["properties"]
    check("presentation" in fields and "theme.palette" in caps["features"], "schema and theme capability")
    check("custom" in fields["theme"]["properties"]["palette"]["enum"], "custom palette schema")
    rr("new", "--example", "presentation", "--outdir", root)
    argv = ["--spec", spec, "--root", root]
    rr("validate-spec", *argv)
    lint = json.loads(rr("lint", *argv, "--strict", "--fail-on-warn", "--json"))
    check(not lint["issues"], "lint")
    plans = json.loads(rr("explain", *argv, "--json"))["editions"]
    for resolved in [[], ["--root",root]]:
        before = json.loads(rr("migrate", "--spec",spec, "--format","json",*resolved))
        (root / "source.json").write_text(json.dumps(before))
        rr("migrate","--spec",root/"source.json","--format","toml","--out",root/"back.toml","--force",*resolved)
        after = json.loads(rr("migrate","--spec",root/"back.toml","--format","json",*resolved))
        check(before == after, "lossy round trip")
    rr("render", *argv, "--outdir", dest, "--validate")
    for edition, count in (("main",0),("full",1)):
        html = dest / edition / "report.html"
        audit = json.loads(rr("inspect-html", html, "--json", "--validate"))
        check(audit["views"]["theme"] == plans[edition]["theme"] and
              audit["views"]["theme"]["palette"] == "taffish", "default screen palette")
        check(audit["details"]["total"] == count == plans[edition]["details"]["total"], "detail projection")
        check(audit["logical_images"] == 2 and audit["presentation_references"] == 3, "image usage")
        check([d["slides"] for d in audit["views"]["presentation"]["decks"]] ==
              [["means","compare"],["compare","means"]], "deck order")
        check(json.loads(rr("list-assets",html,"--json"))["integrity"] == "verified", "build")
    check(not any(b"check_link" in p.read_bytes() for p in (dest/"main").iterdir()), "full leakage")
    check(run(renderer,"render",*argv,"--outdir",dest,check=False).returncode == 2, "overwrite")
print("PRESENTATION_SMOKE_OK editions=2 views=2 decks=2")

# Only check the portable output contract here. Pixel geometry, timing and
# browser-specific typography belong to browser-editorial.cjs, never to buildx.
with TemporaryDirectory() as base:
    root = Path(base) / "riverside"
    dest = Path(base) / "delivery"
    rr("new", "--example", "editorial", "--outdir", root)
    argv = ["--spec", root / "report.toml", "--root", root]
    rr("validate-spec", *argv)
    rr("lint", *argv, "--strict", "--fail-on-warn")
    rr("render", *argv, "--outdir", dest, "--validate")
    for edition, count in (("main", 0), ("full", 1)):
        html = dest / edition / "report.html"
        audit = json.loads(rr("inspect-html", html, "--json", "--validate"))
        check(audit["details"]["total"] == count, "editorial details")
        check(len(audit["views"]["presentation"]["slides"]) == 29, "editorial deck")
        check('data-preset="editorial"' in html.read_text(encoding="utf-8"), "editorial preset")
print("EDITORIAL_SMOKE_OK editions=2 slides=29")
