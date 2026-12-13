"""Opt-in editorial layout: typed inputs and public, synthetic source material."""
from copy import deepcopy
from pathlib import Path
import tempfile
import tomllib
import unittest

from taffish_report_render import cli, codec, compiler, outputs, reader, starter


class EditorialTest(unittest.TestCase):
    def setUp(self):
        self.source = Path(__file__).resolve().parents[1] / "examples" / "editorial"
        self.doc = cli.parse_spec(self.source / "report.toml")

    def test_editable_map_and_order(self):
        cli.validate_spec(self.doc)
        back = tomllib.loads(codec.dump_toml_spec(self.doc))
        self.assertEqual(back, self.doc)
        self.assertEqual([len(g["sections"]) for g in back["project"]["research_map"]["groups"]],
                         [3, 2, 2, 1])
        self.assertEqual(len(back["presentation"]["slides"]), 29)
        self.assertEqual(back["presentation"]["slides"][2]["front_matter"], True)

    def test_invalid_chapter_and_language(self):
        for changes, error in [
            ({"chapters": {"change": {"number": "7"}}}, "not in this group"),
            ({"chapters": {"routes": {"label": {"zh": "章"}}}}, "label.en"),
            ({"chapters": {"routes": {"number": 0}}}, "expected string"),
            ({"agenda_lable": "Bad"}, "unknown field"),
            ({"question": {"en": "What?"}}, "question.zh"),
        ]:
            doc = deepcopy(self.doc)
            doc["project"]["research_map"]["groups"][0].update(changes)
            with self.assertRaisesRegex(cli.RenderError, error):
                cli.validate_spec(doc)

    def test_background_is_not_chapter(self):
        for index, changes in [(0, {"front_matter": True}), (2, {"chapter_intro": True})]:
            doc = deepcopy(self.doc)
            doc["presentation"]["slides"][index].update(changes)
            with self.assertRaisesRegex(cli.RenderError, "front_matter"):
                cli.validate_spec(doc)

    def test_language_control_cardinality_and_order(self):
        self.assertEqual(reader.language_controls(["ja"], "ja"), "")
        choices = reader.language_controls(["en", "zh"], "zh")
        self.assertEqual(choices.count("<button "), 2)
        self.assertLess(choices.index('data-lang-toggle="en"'), choices.index('data-lang-toggle="zh"'))
        self.assertEqual(choices.count('aria-pressed="true"'), 1)
        self.assertIn('aria-label="中文" aria-pressed="true"', choices)
        self.assertIn('class="trr-lang-short">EN</span>', choices)
        menu = reader.language_controls(["ja", "zh", "en"], "ja")
        self.assertIn('<select ', menu)
        self.assertNotIn("<button ", menu)
        self.assertEqual(menu.count('<option '), 3)
        self.assertIn('selected>日本語</option>', menu)

    def test_language_selector_is_opt_in(self):
        for modern in (False, True):
            doc = cli.parse_spec(Path(__file__).parent / "browser" / "mono.toml")
            if not modern:
                for k in ("theme", "schema_version", "presentation"):
                    del doc[k]
                # Legacy titles require zh and en keys even with one visible language.
                for item in (doc["project"], doc["sections"][0]):
                    item["title"].update(zh="示例", en="Example")
            with tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                html, _, _ = cli.render_report(doc, root, root / "report.toml", root / "test.html")
            self.assertEqual('data-lang-toggle="ja"' in html, not modern)
            self.assertEqual('role="group" hidden' in html, modern)

    def test_editorial_is_opt_in(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "demo"
            starter.make_editorial(root, outputs.detail)
            with self.assertRaises(FileExistsError):
                starter.make_editorial(root, outputs.detail)
            doc = self.doc
            doc["project"]["research_map"]["groups"][0]["chapters"]["routes"]["number"] = "<i>01</i>"
            for preset in ("editorial", "academic"):
                doc["theme"]["preset"] = preset
                manifest = compiler.resolve(doc, root, edition="main")
                html, _, _ = cli.render_report(manifest, root, root / "report.toml", root / "test.html",
                                               edition="main", prepared=True)
                self.assertEqual('data-preset="editorial"' in html, preset == "editorial")
                self.assertEqual(".trr-reader-shelf .language-switch" in html, preset == "editorial")
                self.assertNotIn("<i>01</i>", html)
                if preset == "editorial":
                    self.assertIn("&lt;i&gt;01&lt;/i&gt;", html)
                    self.assertTrue(html.index("</header>") < html.index('class="trr-roadmap"')
                                    < html.index('id="report-guide"'))
                    self.assertIn('id="chart1"', html)
                    self.assertNotIn('id="record_link"', html)
