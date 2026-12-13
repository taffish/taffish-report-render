"""Golden contracts for schema 0.2, soft migration, projections and references."""

from __future__ import annotations

import json
import tempfile
import tomllib
import unittest
from copy import deepcopy
from pathlib import Path

from taffish_report_render import cli
from taffish_report_render.codec import dump_toml_spec
from taffish_report_render.editions import project
from taffish_report_render.migration import migrate_prototype
from taffish_report_render.spec import component_fields, extend_schema, referenced_components, validate_extensions
from taffish_report_render.starter import PRESENTATION
from taffish_report_render.views import build_views, unused_slides


def sample():
    return tomllib.loads(PRESENTATION)


def legacy():
    return {
        "project": {"title": {"zh": "旧", "en": "Old"}},
        "template": "taffish-flow-report",
        "sections": [{"title": {"zh": "节", "en": "Section"}, "id": "results", "components": [
            {"id": "a", "type": "plot_card", "image": "first.svg", "alt": "Shared alt"},
            {"id": "b", "type": "plot_card", "image": "second.svg"},
        ]}],
        "presentation": {"slides": [
            {"figure": "a", "title": "甲", "title_en": "A", "summary": "One", "case_target": "b"},
            {"figure": "b", "title": "B", "summary": "Two"},
        ]},
    }


class ExtensionTest(unittest.TestCase):
    def setUp(self):
        self.doc = sample()
        self.section = self.doc["sections"][0]
        self.cards = self.section["components"]
        self.show = self.doc["presentation"]
        self.slides = self.show["slides"]

    def assertInvalid(self, pattern: str):
        with self.assertRaisesRegex(cli.RenderError, pattern):
            cli.validate_spec(self.doc)

    def test_codec_roundtrip_type_and_array_tables(self):
        doc = self.doc
        doc["extra"] = {"dotted.key": {"日本語": "x\ny\b\x7f"}, "empty": {}, "mixed": [0, False, 0.0, {}]}
        doc["sections"].append({"components": [
            {"models": [{"pdb": "a.pdb"}, {"pdb": "b.pdb"}], "site_groups": [{"residues": [2, 5]}]},
            {"tracks": [{"url": "local.bed"}], "pages": [{"path": "a.html"}, "b.html"]},
        ], "toc": {}})
        doc["presentation"]["slides"][0]["rows"] = [[{"en": "A", "zh": "甲"}, 0], ["X", False]]
        serialized = dump_toml_spec(doc)
        after = tomllib.loads(serialized)
        self.assertEqual(json.dumps(doc, sort_keys=True), json.dumps(after, sort_keys=True))
        self.assertIn("[[sections.components.models]]", serialized)
        for bad in (None, float("nan"), float("inf")):
            with self.subTest(value=bad), self.assertRaisesRegex(ValueError, "project.bad"):
                dump_toml_spec({"project": {"bad": bad}})

    def test_cli_duplicate_json_key(self):
        with tempfile.TemporaryDirectory() as name:
            path = Path(name) / "duplicate.json"
            path.write_text('{"nested":{"id":"a","id":"b"}}', encoding="utf-8")
            with self.assertRaisesRegex(cli.RenderError, "duplicate JSON key"):
                cli.parse_spec(path)

    def test_export_versions_and_registry(self):
        old = cli.report_json_schema()
        new = extend_schema(old, "0.2")
        self.assertEqual(extend_schema(old, "0.1"), old)
        self.assertNotIn("presentation", old["properties"])
        self.assertEqual(new["properties"]["schema_version"], {"const": "0.2"})
        self.assertIn("presentation", new["properties"])
        self.assertNotIn("image", new["$defs"]["plot_card"]["required"])
        for ctype in cli.COMPONENT_REGISTRY:
            self.assertLessEqual(component_fields(ctype), set(new["$defs"][ctype]["properties"]))
        self.assertNotIn("required", new["$defs"]["noteI18nText"])

    def test_legacy_does_not_claim_presentation(self):
        self.doc["schema_version"] = "0.1"
        self.assertInvalid("0.2")
        doc = legacy()
        del doc["presentation"]
        del doc["sections"][0]["components"][0]["alt"]
        doc.update(embedded_reports=[], old_loose={"value": "x"})
        cli.validate_spec(doc)
        self.assertEqual(project(doc, None), doc)
        self.assertEqual(build_views(doc), {})

    def test_single_and_third_language(self):
        for langs in (["ja"], ["zh", "en", "ja"]):
            doc = {"template": "taffish-flow-report", "languages": langs, "language_default": langs[0],
                   "schema_version": "0.2"}
            title = {lang: f"{lang} reading" for lang in langs}
            doc["project"] = {"title": title}
            doc["sections"] = [{"id": "chapter", "title": title, "note_items": [
                {"kind": "question", "label": title, "body": title}]}]
            doc["brand"] = {"short_name": dict(title)}
            cli.validate_spec(doc)
            del doc["brand"]["short_name"]["ja"]
            with self.assertRaisesRegex(cli.RenderError, r"brand.short_name.ja"):
                cli.validate_spec(doc)

    def test_closed_fields_ranges_and_language_images(self):
        self.cards[0].pop("image")
        self.cards[0]["image_by_language"] = {"zh": "zh.svg", "en": "en.svg"}
        cli.validate_spec(self.doc)
        invalid = [
            (self.cards[0], "image", "also.svg", "image_by_language"),
            (self.cards[0], "alt", {"zh": "标题"}, "alt.en"),
            (self.cards[0], "image_by_language", {"zh": "zh.svg"}, "image_by_language.en"),
            (self.cards[1], "zoom", 1, "boolean"),
            (self.cards[1], "id", "trr-presentation-stage", "reserved"),
            (self.doc, "theme", {"mode": "native"}, "theme.mode"),
            (self.doc, "brand", {"css": "custom"}, "unknown field"),
            (self.doc, "languages", ["zh", "en", "zh"], "duplicate"),
            (self.slides[0], "figures", [{"viewbox": [0, 0, float("nan"), 4]}], "non-finite"),
            (self.slides[0], "figures", [{"viewbox": [0, 0, -1, 4]}], "positive"),
            (self.show, "default_deck", "missing", "default_deck"),
        ]
        for node, key, value, message in invalid:
            with self.subTest(field=key):
                before = dict(node)
                node[key] = value
                self.assertInvalid(message)
                node.clear()
                node.update(before)
                cli.validate_spec(self.doc)

    def test_hidden_cards_and_reverse_entry(self):
        original = deepcopy(self.doc)
        cli.validate_spec(self.doc)
        plan = build_views(project(self.doc, "main"))
        self.assertEqual(self.doc, original)
        self.assertEqual(plan["default_deck"], "brief")
        self.assertEqual([p["reader_component"] for p in plan["slides"]], ["scores", "spread"])
        self.assertEqual(plan["decks"][1]["slides"], ["compare", "means"])
        self.assertEqual(plan["decks"][1]["entries"]["scores"], "means")
        self.show.pop("decks")
        self.show.pop("default_deck")
        plan = build_views(self.doc)
        self.assertEqual(plan["decks"][0]["slides"], ["means", "compare"])
        self.assertEqual(plan["default_deck"], "default")

    def test_shared_slide_target_coverage(self):
        self.slides[0]["target_slide"] = "compare"
        self.show["decks"][1]["slides"] = ["means"]
        self.assertInvalid("outside this deck")
        del self.slides[0]["target_slide"]
        self.show["decks"][0]["slides"] = ["means"]
        self.assertEqual(unused_slides(self.doc), ["compare"])
        self.show["decks"][1]["entries"] = {"spread": "means"}
        self.assertInvalid("entries")
        self.show["decks"][1]["entries"] = {}
        self.show["decks"][1]["slides"] = ["means", "means"]
        self.assertInvalid("duplicate")

    def test_hierarchy_and_groups(self):
        for i in range(1, 6):
            parent = "comparison" if i == 1 else f"sub{i-1}"
            self.doc["sections"].append({"id": f"sub{i}", "title": self.section["title"],
                                         "toc": {"parent": parent}})
        self.assertInvalid("depth exceeds five")
        self.doc["body"]["section_style"] = "cards"
        cli.validate_spec(self.doc)
        self.doc["project"]["research_map"]["groups"][0]["sections"] = ["sub2"]
        self.assertInvalid("top-level")
        self.doc["project"]["research_map"]["groups"] = []
        self.doc["sections"][1], self.doc["sections"][2] = self.doc["sections"][2], self.doc["sections"][1]
        cli.validate_spec(self.doc)
        self.doc["body"]["section_style"] = "hierarchical"
        self.assertInvalid("contiguous")

    def test_edition_pruning_is_replayable(self):
        self.doc["editions"]["notices"] = [{"target": "comparison", "edition": "full", "text": "FULL_ONLY"}]
        self.doc["editions"]["title_suffix"] = {"full": "FULL_ONLY"}
        self.doc["legends"] = [{"key": "flag", "label": "FULL_ONLY", "color": "#aaa", "line": "dashed"}]
        self.doc["delivery"]["sources"].append({"role": "data", "path": "FULL_ONLY.tsv",
                                                "package_id": "P", "component": "check_link", "editions": ["full"]})
        self.doc["references"].extend([{"id": "specific", "text": "FULL_ONLY"},
                                      {"id": "fixed", "number": 1, "text": "Fixed"}])
        self.cards[2].update(legend=["flag"], citations=["specific"])
        self.slides[1]["citations"] = ["fixed"]
        cli.validate_spec(self.doc)
        main = project(self.doc, "main")
        full = project(self.doc, "full")
        for doc in (main, full):
            cli.validate_spec(doc)
            self.assertEqual(project(doc, None), doc)
            self.assertEqual(doc["references"][1]["id"], "guide")
            self.assertEqual(doc["references"][1]["number"], 2)
        self.assertEqual(len(full["references"]), 3)
        self.assertNotIn("FULL_ONLY", json.dumps(main))
        self.assertNotIn("check_link", json.dumps(main))
        self.assertIn("FULL_ONLY", json.dumps(full))
        self.assertEqual(main, project(self.doc, "main"))

    def test_dangling_reference_after_projection(self):
        self.section["links"] = [{"component": "check_link", "label": "must not leak"}]
        self.assertInvalid("edition main")
        self.section["links"] = [{"component": "spread", "section": "comparison", "label": "wrong"}]
        self.assertInvalid("exactly one")
        self.section["links"] = [{"section": "comparison", "label": "valid"}]
        self.cards[1]["editions"] = ["full"]
        self.assertInvalid("unknown field")
        self.cards[1].pop("editions")
        self.cards[0]["citations"] = ["not-here"]
        self.assertInvalid("unknown reference")

    def test_collection_reference_only_deferred_when_explicit(self):
        self.cards.append({"type": "plot_collection", "id": "group", "source": "rows.tsv"})
        self.slides[0]["components"] = ["batch-entry"]
        self.show["decks"][1]["entries"] = {}
        self.assertInvalid("batch-entry")
        self.cards[-1]["id_prefix"] = "batch"
        cli.validate_spec(self.doc)
        self.assertIn("batch-entry", referenced_components(self.doc))
        self.cards.pop()
        with self.assertRaisesRegex(ValueError, "batch-entry"):
            validate_extensions(self.doc, resolved=True)


    def test_table_modes_and_pair_fields(self):
        page = self.slides[1]
        page["figures"] = [{"label": "a"}, {}]
        self.assertInvalid("all figures")
        del page["figures"]
        page.update(layout="figure_table", reader_component="scores", components=["scores"], columns=["id", "n"],
                    rows=[["A", 0], ["B", 1]])
        cli.validate_spec(self.doc)
        page["rows"][1].pop()
        self.assertInvalid("width")
        del page["rows"]
        page.update(row_key="id", row_ids=["A", "B"], components=["scores", "summary"])
        self.cards.append({"type": "table_preview", "id": "summary", "source": "metrics.tsv",
                           "columns": [{"key": "n", "label": {"en": "Count", "zh": "数量"}}]})
        cli.validate_spec(self.doc)
        page["row_ids"].append("A")
        self.assertInvalid("duplicate")

    def test_presentation_only_models(self):
        metric = {"label": "Score", "unit": "points", "value": 0, "range": "0–1",
                  "direction": "higher", "source": "source", "denominator": 1}
        self.show["resources"] = [{"type": "structure_viewer", "id": "model", "pdb": "a.pdb", "metrics": [metric]}]
        self.slides[0].update(layout="models", components=["model"])
        self.assertInvalid("explicit body")
        self.slides[0]["reader_component"] = "scores"
        cli.validate_spec(self.doc)
        metric["missing"] = True
        self.assertInvalid("value or missing")
        del metric["value"]
        cli.validate_spec(self.doc)
        del metric["denominator"]
        self.assertInvalid("denominator")


class PrototypeTest(unittest.TestCase):
    def test_forward_reference_and_translation(self):
        source = legacy()
        slides = source["presentation"]["slides"]
        slides[0].update(second_figure="b", figure_label="Left", second_figure_label="Right",
                         figure_viewbox="1 2 3 4", image_en="en.svg", figure_legend="Legend")
        slides.extend([
            {"figure": "deck_cover", "kind": "cover", "artwork": "a.svg",
             "artwork_alt": "图", "artwork_alt_en": "Image"},
            {"figure": "results", "overview": ["一"], "overview_en": ["One"]},
            {"figure": "deck_end", "kind": "end"},
        ])
        source["project"]["reading_mode"] = "compact"
        original = deepcopy(source)
        doc = migrate_prototype(source)
        cli.validate_spec(doc)
        first = doc["presentation"]["slides"][0]
        self.assertEqual(first["target_slide"], "slide-b")
        self.assertEqual(first["components"], ["a", "b"])
        self.assertEqual(first["figures"][0]["viewbox"], [1, 2, 3, 4])
        self.assertEqual(first["title"], {"zh": "甲", "en": "A"})
        self.assertEqual(doc["body"]["reading_mode"], "compact")
        self.assertEqual(doc["sections"][0]["components"][0]["image_by_language"]["en"], "en.svg")
        self.assertEqual(tomllib.loads(dump_toml_spec(doc)), doc)
        self.assertEqual(source, original)

    def test_table_and_delivery(self):
        source = legacy()
        page = source["presentation"]["slides"][0]
        page.update(rows=[["键", "值"], ["A", 0]], rows_en=[["Key", "Value"], ["A", 0]],
                    rows_layout="strip", table_note="msg")
        source["delivery"] = {"mode": "package_paths", "configuration": "report.toml", "sources": {
            "first.svg": {"kind": "exact", "files": ["first.svg"]},
            "second.svg": {"kind": "data", "files": ["1.tsv", "2.tsv"]},
        }}
        doc = migrate_prototype(source)
        cli.validate_spec(doc)
        self.assertEqual(doc["delivery"]["sources"][0]["asset"], "image")
        self.assertEqual(len(doc["delivery"]["sources"]), 3)
        self.assertEqual(doc["presentation"]["slides"][0]["rows"], [["A", 0]])
        page["rows_en"][1][1] = 1
        with self.assertRaisesRegex(ValueError, "numeric"):
            migrate_prototype(source)

    def test_structure_and_conflicts(self):
        source = legacy()
        slides = source["presentation"]["slides"]
        slides[0]["structure_file"] = "model.pdb"
        migrated = migrate_prototype(source)
        self.assertEqual(migrated["presentation"]["slides"][0]["reader_component"], "a")
        self.assertEqual(migrated["presentation"]["resources"][0]["pdb"], "model.pdb")
        for edits, message in [
            ({"case_target": "unknown"}, "case_target"),
            ({"unrecognised": 2}, "unknown field"),
            ({"second_figure": "b"}, "cannot mix"),
        ]:
            broken = deepcopy(source)
            broken["presentation"]["slides"][0].update(edits)
            with self.subTest(edits=edits), self.assertRaisesRegex(ValueError, message):
                migrate_prototype(broken)
        slides.append(dict(slides[1]))
        with self.assertRaisesRegex(ValueError, "multiple slides|ambiguous"):
            migrate_prototype(source)


if __name__ == "__main__":
    unittest.main()
