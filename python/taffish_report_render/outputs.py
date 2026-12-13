"""Edition-aware writer. A projected build has exactly one promotion point."""
from pathlib import Path
import json
import os
import tempfile
import sys
import ctypes

from . import cli, compiler, editions, inspection


def write_json(path, doc):
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def write(spec_path, root, out, doc, edition=None, validate=True, logical_out=None):
    if out.name in inspection.BASE | {"report_build.json","report.effective.json","report.spec.json","report.spec.toml"}:
        raise cli.RenderError("output name reserved by the report writer")
    html, ctx, manifest = cli.render_report(doc, root, spec_path, logical_out or out, edition=edition, prepared=True)
    folder = out.parent
    folder.mkdir(parents=True, exist_ok=True)
    out.write_text(html, encoding="utf-8")
    cli.record_generated_file(ctx, "report", "renderer-html", out.name, out)
    if edition:
        for label, data in (("effective", {k:v for k,v in manifest.items() if k != "embedded_reports"}),
                            ("normalized", manifest)):
            path = folder / f"report.{label}.json"
            write_json(path, data)
            cli.record_generated_file(ctx, "config", "renderer-"+label, path.name, path)
    else:
        cli.write_config_outputs(spec_path, folder, manifest, ctx)
    if manifest["schema_version"] == "0.2":
        write_json(folder / "report_views.json", ctx.views)
        write_json(folder / "report_relations.json", ctx.relations)
    cli.write_indexes(out, manifest, ctx)
    if manifest["schema_version"] == "0.2":
        config = "report.effective.json" if edition else "report.spec" + spec_path.suffix.lower()
        write_json(folder / "report_build.json", inspection.build(out, ctx, config))
        inspection.read_build(folder, out)
    if validate:
        cli.validate_html_file(out)
    return ctx


def detail(spec_path, root, out):
    write(spec_path, root, out, compiler.resolve(cli.parse_spec(spec_path), root))


def promote(source, target):
    """Use the kernel's no-replacement rename, including the empty-dir race."""
    libc = ctypes.CDLL(None, use_errno=True)
    if sys.platform == "darwin":
        status = libc.renamex_np(os.fsencode(source), os.fsencode(target), 4)
    elif sys.platform.startswith("linux") and hasattr(libc, "renameat2"):
        status = libc.renameat2(-100, os.fsencode(source), -100, os.fsencode(target), 1)
    elif os.name == "nt":
        return source.rename(target)
    else:
        raise cli.RenderError("atomic no-replace directory promotion unavailable on this platform")
    if status != 0:
        errno = ctypes.get_errno()
        raise OSError(errno, os.strerror(errno), target)


def protect(spec_path, root, out, doc, force):
    sources = {spec_path.resolve()}
    for section in doc["sections"]:
        for component in section.get("components", []):
            for _, rel in cli.component_path_values(component):
                sources.add(cli.resolve_path(root, rel, required=False))
    for value in doc.get("provenance", {}).values():
        if isinstance(value, str) and value and len(value)<1024 and not Path(value).is_absolute():
            sources.add((root / value).resolve())
    for key in inspection.BASE | {out.name, "report.spec"+spec_path.suffix.lower(), "report_build.json"}:
        path = out.parent / key
        if not os.path.lexists(path):
            continue
        if (not force or path.is_symlink() or not path.is_file() or path.stat().st_nlink != 1
                or path.resolve() in sources):
            raise cli.RenderError(f"protected input or existing report output: {path}")


def render(args):
    spec_path, root = args.spec, args.root.resolve()
    doc = compiler.normalize(cli.parse_spec(spec_path), root)
    if "editions" not in doc:
        if args.edition or args.outdir:
            raise cli.RenderError("--edition and --outdir require [editions]")
        out = args.out.absolute()
        if out.is_symlink() or (out.exists() and not args.force):
            raise cli.RenderError(f"output already exists: {out}; use --force to overwrite")
        protect(spec_path, root, out, doc, args.force)
        write(spec_path, root, out, editions.project(doc, None), validate=args.validate)
        print(f"rendered: {out}")
        return
    if args.force or bool(args.edition) == bool(args.outdir):
        raise cli.RenderError("editions require --outdir NEW or --edition ID --out NEW/report.html; no --force")
    dest = (args.outdir or args.out.parent).absolute()
    if os.path.lexists(dest):
        raise cli.RenderError(f"destination already exists: {dest}")
    keys = [args.edition] if args.edition else doc["editions"]["build"]
    plans = {key: editions.project(doc, key) for key in keys}
    compiler.preflight(doc, root)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent, prefix=".trr-") as temp:
        staging = Path(temp) / "build"
        summary = {}
        before = spec_path.read_bytes()
        for key, plan in plans.items():
            out = staging / key / "report.html" if args.outdir else staging / args.out.name
            ctx = write(spec_path, root, out, plan, key, logical_out=dest/out.relative_to(staging))
            summary[key] = ctx.views
        if spec_path.read_bytes() != before:
            raise cli.RenderError("input changed during render")
        if args.outdir:
            audit = staging / "_audit"
            audit.mkdir(mode=0o700)
            (audit / ("report.spec" + spec_path.suffix.lower())).write_bytes(before)
            write_json(audit / "editions.json", summary)
        if os.path.lexists(dest):
            raise cli.RenderError(f"destination appeared during render: {dest}")
        promote(staging, dest)
    print(f"rendered: {dest}")
