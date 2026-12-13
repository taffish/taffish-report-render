"""Source-package regressions. No cwltool, engine or network needed.

These check renderer semantics, not whether a CWL engine implements help-v1.
Release QA independently verifies the complete CWL and the actual wrapper.
"""
import argparse
import contextlib
import io
import json
from pathlib import Path
import tempfile
import tomllib
import unittest

from taffish_report_render import cli

APP = Path(__file__).resolve().parents[2]
DOC = json.loads((APP / "docs/interface.cwl").read_text(encoding="utf-8"))
PROCESSES = {p["id"][1:]: p for p in DOC["$graph"]}


def holds(expr, values):
    """Only the predicates used here, on complete, typed renderer examples."""
    op = expr["op"]
    if op == "not":
        return not holds(expr["arg"], values)
    if op in ("all", "any"):
        return (all if op == "all" else any)(holds(arg, values) for arg in expr["args"])
    actual = values.get(expr["ref"]["input"])
    if op == "defined":
        return actual is not None
    if op == "emitted":  # Only boolean flags are tested for emission.
        return actual is True
    if op in ("eq", "ne"):
        return (actual == expr["value"]) == (op == "eq")
    raise AssertionError(op)


def active(items, values):
    return [item for item in items if "when" not in item or holds(item["when"], values)]


def findings(rules, values, severity="error"):
    return {r["key"] for r in active(rules, values)
            if r["severity"] == severity and not holds(r["assert"], values)}


def form(name):
    return PROCESSES[name]["taffish:form"]


def writes(name, **values):
    return {e["key"] for e in active(form(name)["effects"], values)}


class Interface(unittest.TestCase):
    def test_package_and_dispatch(self):
        meta = tomllib.loads((APP / "taffish.toml").read_text(encoding="utf-8"))
        package = meta["package"]
        launcher = meta["command"]["name"]
        self.assertEqual(DOC["taffish:app"], {
            "appName": package["name"], "repository": meta["repository"]["url"],
            "version": f'{package["version"]}-r{package["release"]}', "command": launcher,
        })
        self.assertEqual((DOC["taffish:profile"], DOC["taffish:status"]), ("help-v1", "ready"))
        self.assertEqual(len(PROCESSES), len(DOC["$graph"]))
        for key, suffix in {"main": ["--help"], "package-version": ["--version"],
                            "compile": ["--compile"], "native-help": ["--"],
                            "native-version": ["--", "--version"]}.items():
            self.assertEqual(PROCESSES[key]["baseCommand"], [launcher, *suffix])
            self.assertEqual(form(key)["entry"]["dispatch"],
                             "program" if key.startswith("native-") else "host")
        self.assertEqual(form("package-version")["aliases"], ["-v"])
        self.assertNotIn("aliases", form("native-version"))

    def test_parser_coverage(self):
        commands = next(a for a in cli.build_parser()._actions
                        if isinstance(a, argparse._SubParsersAction)).choices
        self.assertEqual(set(commands), PROCESSES.keys() - {
            "compile", "main", "package-version", "native-help", "native-version"})
        names = PROCESSES["native-help"]["inputs"][0]["type"][1]["symbols"]
        self.assertCountEqual(names, commands.keys())
        for name, parser in commands.items():
            with self.subTest(command=name):
                proc = PROCESSES[name]
                self.assertEqual(proc["baseCommand"], [DOC["taffish:app"]["command"], name])
                actions = {a.dest: a for a in parser._actions if a.dest != "help"}
                self.assertCountEqual(actions, [i["id"] for i in proc["inputs"]])
                for item in proc["inputs"]:
                    action = actions[item["id"]]
                    binding = item["inputBinding"]
                    self.assertEqual(action.option_strings, [binding["prefix"]] if "prefix" in binding else [])
                    self.assertEqual(action.required, not isinstance(item["type"], list))
                    kind = item["type"] if action.required else item["type"][1]
                    if action.choices and action.dest != "schema_version":
                        self.assertCountEqual(kind["symbols"], action.choices)
                    if action.dest == "component":
                        self.assertCountEqual(kind["symbols"], ["all", *cli.COMPONENTS])
                    if isinstance(action, argparse._StoreTrueAction):
                        self.assertEqual(kind, "boolean")

    def test_output_modes_and_rejections(self):
        render = form("render")["rules"]
        for values, error in [
            ({}, "one-destination"), (dict(out="x", outdir="y"), "one-destination"),
            (dict(outdir="d", edition="main"), "selected-file"),
            (dict(out="x", edition="full", force=True), "ordinary-only"),
            (dict(outdir="d", force=True), "ordinary-only"),
        ]:
            self.assertIn(error, findings(render, values))
        self.assertEqual(findings(render, dict(outdir="d", validate=True), "warning"),
                         {"automatic-validation"})
        self.assertTrue(findings(form("new")["rules"], dict(example="editorial", force=True)))
        self.assertTrue(findings(form("native-help")["rules"], dict(help=False)))
        for version in (None, "0.1", "0.2", "0.3"):
            self.assertEqual(bool(findings(form("schema")["rules"], dict(schema_version=version))),
                             version == "0.3")
        self.assertEqual(writes("render", outdir="d"), {"write-batch"})
        self.assertEqual(writes("render", out="f", edition="main"), {"write-selected"})
        self.assertEqual(writes("render", out="-", force=True), {"replace-single", "replace-indexes"})
        for extra in ({}, {"force": None}, {"force": False}):
            self.assertEqual(writes("render", out="-", **extra), {"write-single", "write-indexes"})
            self.assertEqual(writes("new", **extra), {"write-workspace"})
            for command in ("schema", "init", "migrate"):
                self.assertEqual(writes(command, out="f", **extra), {"write-document"})
                self.assertEqual(writes(command, out="f", force=True), {"replace-document"})
                for dest in (None, "-", "./-", "-/", "./-/"):
                    self.assertFalse(writes(command, out=dest, force=True))
                    self.assertIn("ignored-force", findings(form(command)["rules"],
                                                            dict(out=dest, force=True), "warning"))

    def test_native_examples(self):
        # Realize the documented hints only inside a disposable example workspace.
        with tempfile.TemporaryDirectory() as directory, contextlib.chdir(directory):
            Path("prototype.toml").write_text("""
template = "taffish-flow-report"
[project.title]
zh = "示例"
en = "Example"
[[sections]]
id = "result"
title.zh = "结果"
title.en = "Results"
[[sections.components]]
id = "demo_plot"
type = "plot_card"
image = "03_results/example_plot.svg"
alt = "Graph"
[[presentation.slides]]
figure = "demo_plot"
title = "Demo"
summary = "Sample"
""", encoding="utf-8")
            # The starter scenarios create the inputs, then render creates
            # the report used by inspect-html, validate-html and list-assets.
            order = ["new", "render", *(k for k in PROCESSES if k not in ("new", "render"))]
            for name in order:
                proc = PROCESSES[name]
                for scenario in form(name)["scenarios"]:
                    for example in scenario["examples"]:
                        with self.subTest(entry=name, task=scenario["key"], case=example["key"]):
                            values = {v["ref"]["input"]: v["value"] for v in example["values"]}
                            for owner in (form(name), scenario):
                                self.assertFalse(findings(owner.get("rules", []), values))
                            self.assertCountEqual(scenario["results"], [
                                r["key"] for r in active(form(name)["results"], values)])
                            if form(name)["entry"]["dispatch"] == "program":
                                self.replay(name, proc, values)

    def replay(self, name, proc, values):
        # Native argv, not shell text. External author tests exercise CWL encoding.
        argv = proc["baseCommand"][1:]
        for field in sorted(proc["inputs"], key=lambda i: i["inputBinding"]["position"]):
            value = values.get(field["id"])
            if value is None or value is False:
                continue
            binding = field["inputBinding"]
            if "prefix" in binding:
                argv.append(binding["prefix"])
            if isinstance(value, dict):
                value = value["resourceHint"]
            if value is not True:
                argv.append(value)
        stdout, stderr = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            try:
                status = cli.main(argv)
            except SystemExit as exit_request:  # native argparse help/version
                status = exit_request.code
        self.assertEqual(status, 0, (argv, stderr.getvalue()))
        self.assertTrue(stdout.getvalue().strip(), argv)
        for result in active(form(name)["results"], values):
            if "pathFrom" not in result:
                continue
            path = Path(values[result["pathFrom"]["input"]])
            if result["kind"] == "directory":
                self.assertTrue(path.is_dir())
                if name == "new":
                    self.assertTrue((path / "report.toml").is_file())
                else:
                    for edition in ("main", "full"):
                        self.assertTrue((path / edition / "report.html").is_file())
            else:
                self.assertGreater(path.stat().st_size, 0)
                if result["key"] == "document":
                    # Examples are independent; subsequent exports may reuse this name.
                    if path.suffix == ".toml":
                        tomllib.loads(path.read_text(encoding="utf-8"))
                    else:
                        json.loads(path.read_text(encoding="utf-8"))
                    path.unlink()
