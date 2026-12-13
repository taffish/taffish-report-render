"""Extend the standard anonymous fixture without changing the runtime image."""
import argparse
from pathlib import Path
import runpy
import tomllib
from taffish_report_render.codec import dump_toml_spec

base = runpy.run_path(str(Path(__file__).resolve().parents[1] / "prepare-presentation-browser.py"))
label = base["label"]


def extend_cases(root, sections, slides, resources):
    """Extra M4/M5 examples; the default long case is kept stable for other suites."""
    pages = {s["id"]: s for s in slides}
    topics = {s["id"]: s for s in sections}
    (root / "series.tsv").write_text("group\tvalue\nB\t2\nC\t1\nA\t0\n", encoding="utf-8")
    topics["topic04"]["components"].append({
        "type": "table_preview", "id": "series", "source": "series.tsv", "title": label("Series"),
        "columns": [{"key": "group", "label": label("Group")}, {"key": "value", "label": label("Value")}],
    })
    pages["page04"].update(layout="figure_table", components=["score04", "series"],
                           columns=["group", "value"], row_key="group", row_ids=["A", "B"],
                           table_note=label("Source order"))
    pages["page05"].update(layout="figure_table", columns=[label("Group"), label("Value")],
                           rows=[["B", 2], ["A", 0]], rows_layout="strip", table_note=label("Inline rows"))
    pages["page06"].update(figures=[{"viewbox": [0, 0, 250, 260], "label": label("Crop")}],
                           figure_legend=label("Full figure in report"))
    pages["page07"].update(target_slide="page11", chapter_intro=True, chapter_label=label("Group 3"))
    for name, kind in [("page08", "chapter"), ("page09", "overview")]:
        page = pages[name]
        del page["components"], page["reader_component"]
        page.update(kind=kind)
    pages["page09"].update(overview=[label("First"), label("Second")])
    pages["page10"].update(summary_short=label("Short"))
    pages["cover"].update(artwork="figures/spread.svg", artwork_alt=label("Spread"))
    resources[-1]["metrics"].append({
        "label": label("Unmeasured"), "missing": True, "unit": "points", "direction": "neutral",
        "range": "0–1", "denominator": "39", "source": label("Synthetic"),
    })


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--outdir", type=Path, required=True)
    args = parser.parse_args()
    base["generate"](args.outdir)
    root = args.outdir / "long"
    source = root / "report.toml"
    manifest = tomllib.loads(source.read_text())
    show = manifest["presentation"]
    extend_cases(root, manifest["sections"], show["slides"], show["resources"])
    source.write_text(dump_toml_spec(manifest), encoding="utf-8")
