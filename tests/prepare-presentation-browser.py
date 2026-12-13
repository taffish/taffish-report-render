#!/usr/bin/env python3
"""Generate anonymous browser cases using only the actual CLI to write HTML."""
import argparse
import math
from pathlib import Path
import subprocess
import tomllib

from taffish_report_render.codec import dump_toml_spec

CLI = Path(__file__).resolve().parents[1] / "bin/report-render"


def label(name):
    return {"zh": "示例 · " + name, "en": "Illustration · " + name}


def generate(out):
    out.mkdir(parents=True, exist_ok=False)
    for name in ("demo", "long"):
        subprocess.run([CLI, "new", "--example", "presentation", "--outdir", out / name], check=True)
    root = out / "long"
    manifest = tomllib.loads((root / "report.toml").read_text())
    manifest.pop("references")
    manifest.pop("delivery")
    manifest["assets"]["sharing"] = "native"
    sections = manifest["sections"] = []
    toc = manifest["project"]["research_map"]["groups"][0]
    toc["sections"] = [f"chapter{i}" for i in range(1, 9)]
    models = []
    for j in range(2):
        records = []
        for k in range(1, 40):
            x, y, z = math.cos(k) * (3+j), math.sin(k) * (3+j), k * 1.5
            records.append(f"ATOM  {k:5d}  CA  ALA A{k:4d}    {x:8.3f}{y:8.3f}{z:8.3f}  1.00 20.00           C")
        (root / f"model{j}.pdb").write_text("\n".join(records) + "\nEND\n")
        models.append({"pdb": f"model{j}.pdb", "id": f"model{j}", "label": f"Trace {j+1}"})
    for n in range(1, 23):
        parent = f"chapter{1+(n-1)//3}"
        if n % 3 == 1:
            sections.append({"id": parent, "title": label(parent), "components": []})
        group = {"id": f"topic{n:02}", "title": label(f"Topic {n}"), "toc": {"parent": parent}, "components": []}
        sections.append(group)
        for j in ([n, n+22] if n <= 4 else [n]):
            group["components"].append({"type": "plot_card", "layout": "wide", "image": "figures/means.svg",
                "title": label(f"Score {j}"), "id": f"score{j:02}", "toc": {"visible": False}})
        if n <= 19:
            for j in range(10):
                group["components"].append({"type":"plot_card","id":f"window{n}_{j}", "image":"figures/spread.svg",
                                            "title":label(f"Window {n}/{j}"),"toc":{"visible":False}})
    slides = [{"id":kind, "kind":kind, "title": label(kind)} for kind in ("cover","agenda")]
    resources = []
    for i in range(1, 27):
        page = {"id": f"page{i:02}", "title":label(f"Page {i}"), "summary": label("Read the two values in context."),
                "reader_section": f"topic{1+(i-1)%22:02}", "reader_component": f"score{i:02}", "components": [f"score{i:02}"]}
        if i == 2:
            page.update(layout="pair", components=["score02","window2_0"])
        if i in (14, 16):
            page.update(layout="models", components=[])
            for j in range(3):
                ident = f"overlay{i}_{j}"
                resources.append({"type":"structure_viewer","runtime":"ngl","models":models,"title":label(f"Model {j+1}"),
                                  "id":ident,"metrics":[{"label":label("Matched positions"),"value":39,
                                      "unit":"sites","source":"Synthetic","direction":"higher","denominator":"39","range":"0–39"}]})
                page["components"].append(ident)
        slides.append(page)
    slides.append({"id":"end","kind":"end","title":label("End")})
    manifest["presentation"] = {"resources":resources,"slides":slides,"default_deck":"complete","decks":[
        {"id":"complete","title":label("Complete"),"slides":[p["id"] for p in slides]},
        {"id":"review","title":label("Review"),"slides":["page16","page14","page01"]}]}

    def detail(i):
        return {"type":"native_subreport","path":f"child{i}/report.html","detail_id":f"detail{i}",
                "title":label(f"Detail {i}"),"id":f"link{i}","embed_policy":"always",
                "detail_languages":["zh"] if i != 8 else ["zh","en"]}

    for n in reversed(range(1,12)):
        child = tomllib.loads((root/"detail.toml").read_text())
        child["project"]["title"]["zh"] += str(n)
        if n==8:
            child["languages"].append("en")
            child["project"]["title"]["en"] = "Details"
            child["sections"][0]["title"]["en"] = "Records"
            child["sections"][0]["components"][0]["title"]["en"] = "Data"
        if n == 1:
            child["sections"][0]["components"].extend(detail(j) for j in (9,10,11))
        src = root / f"child{n}.toml"
        src.write_text(dump_toml_spec(child))
        subprocess.run([CLI,"render","--root",root,"--spec",src,"--out",root/f"child{n}/report.html","--validate"],check=True)
        if n <= 8:
            sections[-1]["components"].append(dict(detail(n), editions=["full"]))
    (root/"report.toml").write_text(dump_toml_spec(manifest))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--outdir", type=Path, required=True)
    generate(parser.parse_args().outdir)
