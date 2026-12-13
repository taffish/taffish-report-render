#!/usr/bin/env python3
"""Read-only real-data, dual-edition integration case using the RNA-seq example tree."""

import argparse
import csv
import hashlib
import json
import subprocess
from pathlib import Path

from taffish_report_render.codec import dump_toml_spec

FILES = {
    "pca": "03_results/collected_plots/de.pca_plot.png",
    "heatmap": "03_results/collected_plots/de.heatmap.png",
    "metrics": "03_results/collected_tables/de.summary.de_summary.tsv",
    "qc-only": "03_results/collected_html/expression.fastqc_SNF2KO_01/index.html",
}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def preflight(root):
    checks = {}
    for name, rel in FILES.items():
        path = root / rel
        if not path.resolve().is_relative_to(root) or not path.is_file() or not path.stat().st_size:
            raise SystemExit(f"[REAL] missing or unsafe presentation input: {path}")
        checks[name] = digest(path)
    with (root / FILES["metrics"]).open(encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle, delimiter="\t"))
        for key in ("samples", "input_genes"):
            if len([r for r in rows if r.get("metric") == key and r.get("value")]) != 1:
                raise SystemExit(f"[REAL] missing or ambiguous DE summary key: {key}")
    return checks


def spec():
    def label(en, zh):
        return {"en": en, "zh": zh}

    title = label("Yeast RNA-seq", "酵母 RNA-seq")
    plot = label("Sample overview", "样本概览")
    values = label("Summary metrics", "汇总指标")
    cards = [
        {"id": name, "type": "plot_card", "image": FILES[name], "title": text,
         "alt": text, "layout": "wide", "toc": {"visible": False}}
        for name, text in (("pca", label("Sample PCA", "样本主成分图")),
                           ("heatmap", label("Expression heatmap", "表达热图")))
    ]
    cards.extend([
        {"id": "metrics", "type": "table_preview", "title": values, "source": FILES["metrics"]},
        {"id": "qc-only", "type": "native_subreport", "kind": "fastqc", "detail_id": "sample-qc",
         "title": label("FastQC report", "FastQC 报告"), "path": FILES["qc-only"],
         "embed_policy": "always", "detail_languages": ["en"], "editions": ["full"]},
    ])
    slides = [
        {"id": "compare", "title": plot, "reader_section": "expression", "layout": "pair",
         "components": ["pca", "heatmap"], "summary": label("Read the two plots together.", "对照查看两张图。")},
        {"id": "summary", "title": values, "reader_section": "expression", "layout": "figure_table",
         "components": ["heatmap", "metrics"], "row_key": "metric", "row_ids": ["input_genes", "samples"],
         "columns": ["metric", "value"], "summary": label("Review the recorded counts.", "查看原表记录的数量。")},
    ]
    return {
        "schema_version": "0.2", "template": "taffish-flow-report",
        "languages": ["zh", "en"], "language_default": "zh", "project": {"title": title},
        "editions": {"build": ["main", "full"]},
        "sections": [{"id": "expression", "title": title, "components": cards}],
        "presentation": {"slides": slides, "decks": [
            {"id": "talk", "title": plot, "slides": ["compare", "summary"]},
            {"id": "review", "title": values, "slides": ["summary", "compare"], "entries": {"heatmap": "compare"}},
        ]},
        "delivery": {"mode": "package_paths", "sources": [
            {"component": key, "role": "exact", "asset": "image",
             "package_id": "yeast", "path": FILES[key]} for key in ("pca", "heatmap")
        ]},
    }


def check(folder, edition, hashes, renderer):
    html = folder / "report.html"
    subprocess.run([renderer, "inspect-html", html, "--json", "--validate"], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([renderer, "list-assets", html, "--json"], check=True, stdout=subprocess.DEVNULL)
    views = json.loads((folder / "report_views.json").read_text(encoding="utf-8"))
    expected = list(FILES)[:3 if edition == "main" else 4]
    if views["edition"] != edition or [c["id"] for c in views["components"]] != expected:
        raise SystemExit(f"[REAL] {edition}: incorrect body projection")
    orders = [deck["slides"] for deck in views["presentation"]["decks"]]
    if orders != [["compare", "summary"], ["summary", "compare"]]:
        raise SystemExit(f"[REAL] {edition}: incorrect presentation plan")
    with (folder / "report_files.tsv").open(encoding="utf-8") as handle:
        index = {r["path"]: r["sha256"] for r in csv.DictReader(handle, delimiter="\t") if r["status"] == "ok"}
    for name in expected:
        if index.get(FILES[name]) != hashes[name]:
            raise SystemExit(f"[REAL] {edition}: wrong or absent file SHA-256: {name}")
    if edition == "main":
        for file in folder.iterdir():
            if file.is_file() and b"qc-only" in file.read_bytes():
                raise SystemExit(f"[REAL] full-only detail leaked to main: {file.name}")
    return [edition, len(expected), 2, 2, int(edition == "full"), digest(html)]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--renderer", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--preflight", action="store_true")
    args = parser.parse_args()
    root = args.source.resolve()
    hashes = preflight(root)
    if args.preflight:
        print("[REAL] presentation-editions: input preflight passed")
        return
    if not args.renderer or not args.out:
        parser.error("need --renderer and --out")
    args.out.mkdir(parents=True, exist_ok=False)
    source = args.out / "report.toml"
    source.write_text(dump_toml_spec(spec()), encoding="utf-8")
    common = ["--spec", source, "--root", root]
    subprocess.run([args.renderer, "lint", *common, "--strict", "--fail-on-warn"], check=True)
    output = args.out / "reports"
    subprocess.run([args.renderer, "render", *common, "--outdir", output, "--validate"], check=True)
    rows = [check(output / key, key, hashes, args.renderer) for key in ("main", "full")]
    if preflight(root) != hashes:
        raise SystemExit("[REAL] presentation sources changed during the run")
    with (args.out / "rendered_editions.tsv").open("x", encoding="utf-8") as handle:
        writer = csv.writer(handle, delimiter="\t", lineterminator="\n")
        writer.writerow(["edition", "components", "slides", "decks", "details", "html_sha256"])
        writer.writerows(rows)
    print("[REAL] presentation-editions: both editions passed")


if __name__ == "__main__":
    main()
