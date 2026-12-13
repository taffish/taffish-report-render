"""Synthetic reader and independent-detail regression tests (no customer data)."""
from __future__ import annotations

import argparse
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from taffish_report_render import cli, details, inspection, reader


def native(entries, sharing="native", title="fixture", manifest=None):
    index, scripts = details.payloads(entries, sharing, manifest)
    return inspection.seal('<!doctype html><html data-template="taffish-flow-report"><head><style>p {color:red}</style>'
            '<title>' + title + '</title></head><body><script>window.trrTest=true</script>'
            '<script type="application/json" id="embedded-subreports-data">' +
            cli.script_safe_json(index) + "</script>" + scripts + "</body></html>")


def entry(key, html, uid=None):
    return {"id": uid or key, "html": html, "detail_id": key, "detail_languages": ["zh"]}


class DetailTests(unittest.TestCase):
    def test_sharing_reassembles_exact_utf8_without_rewriting_opaque_html(self):
        opaque = '<!doctype html>\r\n<script>var x = "中文";</script>\n<p>e\u0301 & 😀</p>'
        leaf = native([], title="leaf")
        child = native([entry("leaf", leaf)], title="child")
        parent = native([entry("child", child), entry("leaf", leaf), entry("old", opaque)])
        self.assertNotIn("中文", parent)
        restored = details.unpack(parent)
        self.assertEqual([r["html"] for r in restored], [child, leaf, opaque])
        self.assertEqual([r["mode"] for r in restored], ["native", "native", "opaque"])
        self.assertTrue(set(restored[0]["parts"]) & set(restored[1]["parts"]))
        self.assertEqual(len(restored[2]["parts"]), 1)
        self.assertEqual(details.inventory(parent),
                         dict(direct=["child", "leaf", "old"], nested=[], total=3, complete=False))
        no_opt_in = native([entry("leaf", leaf)], sharing="document")
        self.assertEqual(details.unpack(no_opt_in)[0]["mode"], "opaque")
        self.assertEqual(details.unpack(native([entry("p", no_opt_in)]))[0]["mode"], "opaque")

    def test_inventory_repeated_entries_shared_grandchild_and_pages(self):
        shared = native([entry("W", native([]))])
        parent = native([entry("U", shared), entry("V", shared), entry("U", shared, "U2")])
        self.assertEqual(details.inventory(parent), dict(direct=["U", "V"], nested=["W"], total=3, complete=True))
        manifest = {"sections": [{"components": [
            {"type": "native_subreport", "id": "a", "detail_id": "A"},
            {"type": "native_subreport", "id": "b", "detail_id": "B", "embed_policy": "never"},
        ]}]}
        pages = native([entry("a", native([])), entry("a--index", "<p>linked page</p>")], manifest=manifest)
        self.assertEqual(details.inventory(pages), dict(direct=["A", "B"], nested=[], total=2, complete=False))
        self.assertEqual([r["id"] for r in details.unpack(pages)], ["a", "a--index"])

    def test_reject_bad_index_block_digest_cycle_and_length(self):
        html = native([entry("U", native([]))])
        for replacement in (
            html.replace('data-trr-block="', 'data-trr-lost="', 1),
            html.replace('"id":"U"', '"id":"V"', 1),
            re.sub(r'(data-trr-block="[a-f0-9]+">)[^<]+', r'\g<1>YQ==', html, count=1),
            html.replace('data-trr-details="1"', 'data-trr-details="0"'),
        ):
            with self.assertRaises(cli.RenderError):
                details.unpack(replacement)
        with patch.object(details, "_MAX_DOCUMENT", 10), self.assertRaises(cli.RenderError):
            details.unpack(html)
        with patch.object(details, "_MAX_TOTAL", 10), self.assertRaises(cli.RenderError):
            details.unpack(html)
        with self.assertRaisesRegex(cli.RenderError, "native document digest"):
            native([entry("U", html.replace("fixture", "other"))])
        with self.assertRaisesRegex(cli.RenderError, "U -> V -> U"):
            native([entry("U", native([entry("V", html)]))])
        with self.assertRaisesRegex(cli.RenderError, "conflicting"):
            native([entry("A", "x"), entry("A", "y", "other")])
        with self.assertRaisesRegex(cli.RenderError, "conflicting"):
            native([entry("A", "x"), dict(entry("A", "x", "other"), detail_languages=["en"])])


class ReaderTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        token = cli._locale.set((["zh", "en"], "zh"))
        self.addCleanup(cli._locale.reset, token)
        self.ctx = cli.RenderContext(Path(tmp.name))
        self.spec = {
            "language_default": "zh",
            "project": {"research_map": {"groups": [{"id": "G", "title": "<guide>", "sections": ["A"]}]}},
            "body": {"section_style": "hierarchical"},
            "sections": [{"id": "A", "title": "First"},
                         {"id": "B", "title": "Second", "toc": {"parent": "A"}}],
            "references": [{"id": "source", "number": 9, "text": "<ref>"}],
            "delivery": {"mode": "package_paths", "sources": []},
        }
        reader.setup(self.spec, self.ctx)

    def test_structure_titles_links_references(self):
        sec = dict(self.spec["sections"][1], links=[{"section": "A", "label": "<return>"}],
                   citations=["source"])
        html = reader.section(cli.render_section_shell(sec, ""), sec, self.ctx)
        self.assertIn('<h3 data-trr-depth="2">', html)
        self.assertIn('href="#A">', html)
        self.assertIn('&lt;return&gt;', html)
        self.assertIn('href="#trr-reference-source">[9]', html)
        extras = reader.extras(self.spec, self.ctx)
        self.assertIn("&lt;guide&gt;", extras["hero"])
        self.assertIn("&lt;ref&gt;", extras["footer"])
        self.assertNotIn("trr-brand", extras["sidebar"])

    def test_figure_variants_and_download_scope(self):
        for lang in ("zh", "en"):
            (self.ctx.root / (lang + ".svg")).write_text(f'<svg><text>{lang}</text></svg>')
        plot = dict(type="plot_card", id="plot", title="Figure 1", image="zh.svg", layout="wide",
                    alt={"en": "ABC", "zh": "甲"}, image_by_language={"zh": "zh.svg", "en": "en.svg"},
                    caption="Caption", note="Note")
        self.ctx.reader_sources["plot"].append(dict(package_id="A", path="here/fig.svg", role="exact"))
        result = reader.component(cli.render_plot_card(plot, self.ctx), plot, self.ctx)
        self.assertLess(result.index("<figcaption>"), result.index("<img "))
        self.assertLess(result.index("<img "), result.index("Caption"))
        self.assertIn('alt="甲"', result)
        self.assertIn('data-trr-images="', result)
        self.assertNotIn(" download=", result)
        self.assertNotIn('href="zh.svg"', result)
        self.assertIn("here/fig.svg", result)
        self.assertEqual([r.path for r in self.ctx.assets], ["zh.svg", "en.svg"])

    def test_preview_count_and_column_metadata(self):
        (self.ctx.root / "source.tsv").write_text('group\tvalue\nA\t1\nB\t0\n')
        item = dict(id="test", type="table_preview", source="source.tsv", preview_rows=1, max_embed_rows=1,
                    columns=[dict(key="value", label="Observed", unit="u", description="Measured", baseline="A")])
        actual = reader.component(cli.render_table_preview(item, self.ctx), item, self.ctx)
        for text in ["Preview: 1 of 2", "Observed", "Measured", "Baseline", "max_embed_rows=1", "<code>value"]:
            self.assertIn(text, actual)
        self.assertEqual(actual.count('<table '), 1)
        item["columns"][0]["key"] = "bad"
        with self.assertRaisesRegex(cli.RenderError, "bad"):
            reader.component(cli.render_table_preview(item, self.ctx), item, self.ctx)


def make_fixture(root):
    """An extra source-only reader case for tests/browser-reader.cjs."""
    root.mkdir(parents=True, exist_ok=False)
    for n, lang in enumerate(("zh", "en")):
        (root / (lang + ".svg")).write_text(
            '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="120" viewBox="0 0 500 120">'
            f'<rect width="500" height="120" fill="#c{n}ddf0"/><text x="70" y="85" font-size="50">{lang}</text></svg>')
    (root / "source.tsv").write_text("group\tvalue\nA\t1\nB\t2\n")
    (root / "legacy.html").write_text("<!doctype html><title>Opaque</title><p>Opaque</p>"
                                     "<script>window.opaqueFixture=true</script>")
    (root / "report.toml").write_text('''schema_version="0.2"
template="taffish-flow-report"
languages=["zh","en"]
language_default="zh"
[project]
title={zh="阅读",en="Reader"}
[[project.research_map.groups]]
title="Question"
id="Q"
sections=["first"]
[body]
section_style="hierarchical"
reading_mode="compact"
[theme]
mode="system"
preset="academic"
[brand]
logo_light="zh.svg"
logo_dark="en.svg"
short_name="Fixture"
footer="Footer"
[[legends]]
key="case"
label="Groups"
shape="circle"
color="#337aaa"
missing="No group"
[[sections]]
id="first"
title={zh="第一",en="First"}
links=[{component="scores",label="Scores"}]
[[sections]]
id="second"
title={zh="第二",en="Second"}
toc.parent="first"
[[sections.components]]
type="plot_card"
id="scores"
title={zh="分值",en="Scores"}
alt={zh="中文图",en="English chart"}
image_by_language={zh="zh.svg",en="en.svg"}
legend=["case"]
caption="Caption"
links=[{component="table",label="Data"}]
[[sections.components]]
type="table_preview"
id="table"
title={zh="表格",en="Table"}
source="source.tsv"
preview_rows=1
columns=[{key="value",label={zh="值",en="Value"},description="Measured",unit="u",baseline="A"}]
[[sections.components]]
type="native_subreport"
id="old"
title={zh="旧版",en="Legacy"}
path="legacy.html"
detail_id="legacy"
detail_languages=["en"]
embed_policy="always"
[delivery]
mode="package_paths"
[[delivery.sources]]
component="table"
role="data"
package_id="current"
path="data/observations.tsv"
source="source.tsv"
embed_download=true
''')
    subprocess.run([Path(__file__).resolve().parents[1] / "bin" / "report-render", "render",
                    "--spec", root / "report.toml", "--root", root, "--validate",
                    "--out", root / "rendered/report.html"], check=True)


if __name__ == "__main__":
    if "--fixture" in sys.argv:
        parser = argparse.ArgumentParser()
        parser.add_argument("--fixture", type=Path, required=True)
        make_fixture(parser.parse_args().fixture)
    else:
        unittest.main()
