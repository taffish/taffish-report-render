"""Check actual Chrome A4 text, not just intact HTML or CSS computed widths."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import sys
import unicodedata

from pypdf import PdfReader


def compact(text):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", text))


def check(folder, case):
    lang = case["lang"]
    path = folder / f"{lang}.pdf"
    assert hashlib.sha256(path.read_bytes()).hexdigest() == case["pdf"]
    pages = [compact(p.extract_text()) for p in PdfReader(path).pages]
    header, *rows = (folder / "Anonymous/Rows.tsv").read_text().splitlines()
    expected = Counter(map(compact, rows + rows[:2]))  # full embedded + preview-only
    found = Counter()
    repeated = []
    for n, text in enumerate(pages, 1):
        if re.search(r"Row\d{3}", text):
            if compact(header) in text.split("Row0", 1)[0]:
                repeated.append(n)
            for row in expected:
                found[row] += text.count(row)
    summary = ("ID类型路径状态源文件字节内嵌字节SHA256信息" if lang == "zh" else
               "IDTypePathStatusSourcebytesEmbeddedbytesSHA256Message")
    data = (folder / "child.html").read_bytes()
    expected_entry = f"entryhtmlchild.htmlembedded{len(data)}{len(data)}{hashlib.sha256(data).hexdigest()}"
    body = "".join(pages)
    checks = {
        "rows_and_values": len(rows) == 88 and found == expected,
        "repeated_headers": len(repeated) > 1 and len(repeated) == sum(
            bool(re.search(r"Row\d{3}", text)) for text in pages),
        "eight_columns": body.count(summary + expected_entry) == 1,
        "no_controls": not any(label in body for label in (
            "Searchfulltable", "Showfulltable", "Hidefulltable", "搜索完整表格", "收起完整表格", "展开完整表格")),
    }
    return {"lang": lang, "pages": len(pages), "header_pages": repeated,
            "matched": sum(found.values()), "checks": checks}


if __name__ == "__main__":
    root = Path(sys.argv[1])
    runs = json.loads((root / "receipt.json").read_text())["runs"]
    results = [check(root, case) for case in runs]
    with (root / "audit.json").open("x") as out:
        json.dump(results, out, indent=2)
    print(results)
    sys.exit(int([case["lang"] for case in results] != ["en", "zh"] or
                 not all(all(case["checks"].values()) for case in results)))
