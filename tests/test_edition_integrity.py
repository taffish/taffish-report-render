"""Projection and integrity checks independent of page layout or screenshots."""
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from taffish_report_render import cli, inspection, outputs, presentation, starter


class EditionIntegrity(unittest.TestCase):
    def test_example_data_matches_both_graphics(self):
        import csv
        from xml.etree import ElementTree as ET
        table = next(self.root.rglob("observations.tsv"))
        with table.open() as source:
            rows = list(csv.DictReader(source, delimiter="\t"))
        self.assertEqual(len(rows), 6)
        means = ET.parse(self.root / "figures/means.svg").findall(".//{*}g/{*}rect")
        dots = ET.parse(self.root / "figures/spread.svg").findall(".//{*}circle")
        self.assertEqual((len(means), len(dots)), (2, 6))
        for group, bar in zip(("A", "B"), means):
            values = [int(r["value"]) for r in rows if r["group"] == group]
            points = [220 - int(p.get("cy")) for p in dots if (int(p.get("cx")) < 250) == (group == "A")]
            self.assertCountEqual(values, points)
            self.assertEqual(int(bar.get("height")), sum(values) / len(values))

    def test_guide_reflects_actual_edition(self):
        self.batch()
        for edition in ("main", "full"):
            html = (self.dest / edition / "report.html").read_text()
            self.assertEqual("3. Open native reports" in html, edition == "full")
            self.assertEqual("使用原生报告按钮" in html, edition == "full")
            self.assertNotIn("Report flow:  .", html)
            self.assertNotIn("Report flow: .", html)

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / "source"
        starter.make_example(self.root, outputs.detail)
        self.spec = self.root / "report.toml"
        self.dest = self.root.parent / "batch"

    def invoke(self, *args, expected=0):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = cli.main(list(map(str, args)))
        self.assertEqual(code, expected, err.getvalue())
        return out.getvalue(), err.getvalue()

    def batch(self, *options, expected=0):
        return self.invoke("render", "--spec", self.spec, "--root", self.root,
                           "--outdir", self.dest, *options, expected=expected)

    def test_batch_single_replay_and_noninterference(self):
        self.batch()
        data = (self.dest/"main/report.effective.json").read_text()
        self.assertNotIn("check_link", data)
        self.assertNotIn("editions", json.loads(data))
        for edition in ("full", "main"):
            file = self.dest/edition/"report.html"
            out = self.dest.parent/("one-"+edition)/"report.html"
            self.invoke("render","--spec",self.spec,"--root",self.root,"--edition",edition,"--out",out)
            self.assertEqual(inspection.inspect(file.read_text())["views"], inspection.inspect(out.read_text())["views"])
            self.invoke("validate-spec","--spec",file.parent/"report.effective.json","--root",self.root)
        first = (self.dest/"main/report.html").read_bytes()
        self.batch("--force",expected=2)
        self.batch(expected=2)
        self.dest = self.root.parent/"other"
        self.batch()
        self.assertEqual(first, (self.dest/"main/report.html").read_bytes())

    def test_fail_closed_tampering_and_missing_files(self):
        self.batch()
        left, right = self.dest/"main", self.dest/"full"
        file = left/"report.html"
        (left/"report_views.json").write_bytes((right/"report_views.json").read_bytes())
        self.invoke("list-assets",file,"--json",expected=2)
        (left/"report_build.json").unlink()
        self.invoke("list-assets",left,expected=2)
        file.write_bytes(file.read_bytes().replace(b"image/svg+xml",b"application/octet-stream",1))
        self.invoke("inspect-html",file,"--validate",expected=2)

    def test_second_edition_io_failure_and_race(self):
        writer = outputs.write
        def fail(*args, **kwargs):
            if args[4] == "full":
                raise OSError("injected disk failure")
            return writer(*args, **kwargs)
        with patch.object(outputs,"write",side_effect=fail):
            self.assertIn("disk failure", self.batch(expected=2)[1])
        self.assertFalse(self.dest.exists())
        self.dest.mkdir()
        stage = self.root.parent / "stage"
        stage.mkdir()
        with self.assertRaises(OSError):
            outputs.promote(stage, self.dest)
        self.assertTrue(stage.is_dir())

    def test_bad_crop_and_svg(self):
        for crop in ([0,0,501,1],[0,0,0,1],[0,0,float("nan"),1]):
            with self.assertRaises(cli.RenderError):
                presentation.graphic(self.root, "figures/means.svg", crop)
        file = self.root/"unsafe.svg"
        for bad in ['<script/>','<image href="https://invalid.test"/>','<rect onclick="x"/>',
                    '<style>@import "remote.css";</style>']:
            file.write_text("<svg>"+bad+"</svg>")
            with self.assertRaises(cli.RenderError):
                presentation.graphic(self.root, "unsafe.svg")

    def test_no_force_over_source_or_duplicate_keys(self):
        self.invoke("render","--spec",self.root/"detail.toml","--root",self.root,
                    "--out",self.root/"detail.toml","--force",expected=2)
        self.invoke("migrate","--spec",self.spec,"--out",self.spec,"--force",expected=2)
        bad = self.root / "dup.json"
        bad.write_text('{"schema_version":"0.2","schema_version":"0.1"}')
        self.assertIn("duplicate JSON",self.invoke("validate-spec","--spec",bad,expected=2)[1])

    def test_no_hidden_dependency_and_wrong_exact_download(self):
        self.spec.write_text(self.spec.read_text().replace('asset = "image"',
            'asset = "image"\nembed_download = true\nsource = "figures/spread.svg"'))
        self.assertIn("digest mismatch", self.batch(expected=2)[1])
        self.assertFalse(self.dest.exists())
        lint, _ = self.invoke("lint","--spec",self.spec,"--root",self.root,"--json",expected=1)
        self.assertEqual(json.loads(lint)["summary"]["errors"],1)

    def test_size_boundary(self):
        for size, expected in ((49_999_999,0),(50_000_000,0),(99_999_999,0),(100_000_000,1)):
            with patch.object(cli,"html_summary",return_value={"bytes":size}):
                self.invoke("inspect-html","test.html","--json",expected=expected)
