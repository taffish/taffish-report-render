"""Schema 0.2 screen palettes, independent of layout and scientific graphics."""
import json
from pathlib import Path
import tempfile
import tomllib
import unittest

from taffish_report_render import cli, codec, compiler, inspection, palette, spec, starter


def sample():
    return tomllib.loads(starter.PRESENTATION)


class PaletteTest(unittest.TestCase):
    def test_defaults_and_version_gate(self):
        doc = sample()
        del doc["theme"]
        manifest = compiler.normalize(doc, None)
        expected = {"palette": "taffish", "mode": "light", "preset": "classic"}
        self.assertNotIn("theme", manifest)
        self.assertEqual(cli.explain_manifest(manifest)["theme"], expected)
        self.assertIn("theme.palette", cli.capabilities()["features"])
        schema = spec.extend_schema(cli.report_json_schema(), "0.2")["properties"]["theme"]
        self.assertEqual(schema["properties"]["palette"]["enum"], ["taffish", "teal", "custom"])
        self.assertNotIn("theme", cli.report_json_schema()["properties"])
        old = {k: doc[k] for k in ("template", "languages", "language_default")}
        old.update(project={"title": {"en": "Old", "zh": "旧"}},
                   sections=[{"id": "a", "title": {"en": "First", "zh": "第一章"}}])
        self.assertNotIn("theme", cli.explain_manifest(compiler.normalize(old, None)))
        old["theme"] = {"palette": "taffish"}
        with self.assertRaisesRegex(cli.RenderError, "requires schema_version"):
            cli.validate_spec(old)

    def test_preset_palette_and_mode_are_orthogonal(self):
        doc = sample()
        for name in ("taffish", "teal"):
            for preset in ("classic", "minimal", "editorial"):
                for mode in ("light", "dark", "system"):
                    theme = doc["theme"] = dict(preset=preset, mode=mode, palette=name)
                    cli.validate_spec(doc)
                    self.assertEqual(palette.custom_palette_css(theme), "")
                    self.assertEqual(palette.effective_theme(doc), theme)

    def test_reject_malformed_and_misplaced_colors(self):
        doc = sample()
        wrong = [{"palette": "invalid"}, {"palette": "custom"},
                 {"light": {"accent": "#123456"}}, {"palette": "teal", "dark": {"primary": "#112233"}},
                 {"palette": "taffish", "light": {"surface": "#123456"}},
                 {"palette": "custom", "light": {}},
                 {"palette": "custom", "light": {"prmary": "#123456"}},
                 {"palette": "custom", "dark": "night"}]
        for value in ("#123", "#12345678", "123456", "#abcdef\n", "#aBgdef", "#ff0000; }",
                      "#000000</style>", "red", 123456, True, ["#123456"]):
            wrong.append({"palette": "custom", "dark": {"primary": value}})
        for theme in wrong:
            with self.subTest(theme=theme):
                doc["theme"] = theme
                with self.assertRaisesRegex(cli.RenderError, "theme"):
                    cli.validate_spec(doc)
                with self.assertRaisesRegex(ValueError, "theme"):
                    palette.custom_palette_css(theme)

    def test_partial_theme_round_trip_and_contrast(self):
        doc = sample()
        theme = doc["theme"]
        theme.update(palette="custom", light={"accent": "#FfFfFF"},
                     dark={"primary": "#98D4aC", "surface": "#0F1830"})
        issues, manifest = cli.lint_spec(doc, strict=True)
        self.assertEqual(issues, [])
        self.assertEqual(tomllib.loads(codec.dump_toml_spec(json.loads(json.dumps(manifest)))), manifest)
        self.assertEqual(manifest["theme"], theme)
        css = palette.custom_palette_css(theme)
        self.assertTrue(css.startswith("@media screen"))
        self.assertEqual(css.count("--trr-"), 3)
        self.assertIn("--trr-primary: #98D4aC;", css)
        self.assertNotIn("--trr-background", css)
        for mode, key, value, pair in [
            ("light", "primary", "#FFFFFF", "on_action"),
            ("dark", "primary", "#141a25", "surface"),
            ("light", "background", "#182332", "ink"),
            ("dark", "surface", "#aabbd3", "muted"),
        ]:
            with self.subTest(mode=mode, key=key):
                doc["theme"] = {"palette": "custom", mode: {key: value}}
                issues, _ = cli.lint_spec(doc, strict=True)
                self.assertTrue(any(i.severity == "warn" and i.location == f"theme.{mode}.{key}"
                                    and "low contrast" in i.message and pair in i.message for i in issues))
                self.assertEqual(cli.lint_status(issues)[0], 0)

    def test_render_inventory_and_resealed_mismatch(self):
        doc = {"schema_version": "0.2", "template": "taffish-flow-report",
               "project": {"title": {"en": "Example", "zh": "示例"}},
               "sections": [{"id": "a", "title": {"en": "Section", "zh": "第一章"}}]}
        doc["theme"] = {"palette": "custom", "mode": "dark", "light": {"primary": "#123456"},
                        "dark": {"accent": "#A9BECE", "background": "#0B1525"}}
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            html, ctx, manifest = cli.render_report(doc, root, None, root / "page.html")
        expected = {"preset": "classic", **doc["theme"]}
        self.assertEqual(manifest["theme"], doc["theme"])
        self.assertEqual(ctx.views["theme"], expected)
        self.assertEqual(inspection.inspect(html)["views"]["theme"], expected)
        self.assertIn(palette.custom_palette_css(doc["theme"]), html)
        for before, after in [('data-palette="custom"', 'data-palette="teal"'),
                              ("--trr-accent: #A9BECE;", "--trr-accent: #A9BECD;")]:
            altered = inspection.SEAL.sub("", html).replace(before, after, 1)
            with self.assertRaisesRegex(ValueError, "theme|palette"):
                inspection.inspect(inspection.seal(altered))
