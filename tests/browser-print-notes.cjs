// Offline Chrome + pdfplumber regression. Usage from app root:
// node tests/browser-print-notes.cjs NEW_DIR [FROZEN_CONTROL_HTML]
// Optional TAFFISH_TEST_BROWSER and TAFFISH_PDF_PYTHON select the local tools.
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
const {createHash} = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {pathToFileURL} = require("node:url");
const {chromium} = require("playwright");

const app = path.resolve(__dirname, "..");
const out = path.resolve(process.argv[2]);
const digest = file => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const record = {driver: digest(__filename), control: Boolean(process.argv[3]), pdfs: [], errors: [], remote: []};
fs.mkdirSync(out);

function fixture() {
  if (record.control) return path.resolve(process.argv[3]);
  const root = path.join(out, "material"), spec = path.join(root, "report.toml");
  const file = path.join(out, "rendered", "report.html");
  const env = {...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONPATH: path.join(app, "python")};
  execFileSync(process.env.PYTHON || "python3", ["-B", path.join(__dirname, "build-structured-notes-fixture.py"),
    "--root", root, "--spec", spec], {env});
  execFileSync(path.join(app, "bin/report-render"), ["render", "--spec", spec, "--root", root,
    "--out", file, "--validate"], {env});
  record.spec = digest(spec);
  return file;
}

// Populated PDF text alone misses overprinting. Compare actual non-space glyph
// boxes on different baselines, ignoring small font overhangs and kerning.
const inspect = String.raw`
import hashlib, json, logging, re, sys
from pathlib import Path
import pdfplumber
logging.disable(logging.WARNING)
results = []
for filename in sys.argv[1:]:
    path = Path(filename)
    hits, labels = [], []
    with pdfplumber.open(path) as doc:
        for page in doc.pages:
            spans = sorted((c for c in page.chars if c["text"].strip()), key=lambda c:c["top"])
            labels.extend(re.findall(r"1\.[3456](?!\d)", page.extract_text()))
            for k, a in enumerate(spans):
                for i in range(k + 1, len(spans)):
                    b = spans[i]
                    if b["top"] >= a["bottom"]:
                        break
                    if abs(b["top"]-a["top"]) < .1 and abs(b["bottom"]-a["bottom"]) < .1:
                        continue
                    dx = min(a["x1"], b["x1"]) - max(a["x0"], b["x0"])
                    dy = min(a["bottom"], b["bottom"]) - max(a["top"], b["top"])
                    if dx > max(1, .35 * min(a["width"], b["width"])) and dy > .5 * min(a["height"], b["height"]):
                        hits.append([page.page_number, round(a["x0"], 2), round(a["top"], 2), a["text"], b["text"]])
            page.close()
        results.append(dict(file=path.name, sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
                            pages=len(doc.pages), labels=labels, overlaps=len(hits), examples=hits[:8]))
print(json.dumps(dict(pdfplumber=pdfplumber.__version__, results=results)))
`;

async function run() {
  const file = fixture();
  record.html = digest(file);
  const executablePath = process.env.TAFFISH_TEST_BROWSER ||
    (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined);
  const browser = await chromium.launch({headless: true, executablePath});
  record.browser = browser.version();
  try {
    const context = await browser.newContext({offline: true, reducedMotion: "reduce", viewport: {width: 1440, height: 900}});
    await context.route(/^https?:/, route => { record.remote.push(route.request().url()); return route.abort(); });
    const page = await context.newPage();
    page.on("pageerror", error => record.errors.push(error.message));
    await page.goto(pathToFileURL(file).href);
    for (const lang of ["zh", "en"]) {
      await page.locator('[data-lang-toggle="' + lang + '"]').click();
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.locator("html").getAttribute("data-lang"), lang);
      assert.equal(await page.locator(".plot-card-media.plot-media-note-compact").count(), 3);
      await page.waitForFunction(() => [...document.querySelectorAll(".plot-card-media img")].every(i => i.naturalWidth));
      for (const mm of [0, 10, 12, 15]) {
        const size = mm + "mm", name = lang + "-" + mm + ".pdf";
        const margin = {top: size, bottom: size, left: size, right: size};
        const pdf = await page.pdf({format: "A4", printBackground: true, ...(mm ? {margin} : {})});
        fs.writeFileSync(path.join(out, name), pdf, {flag: "wx"});
        record.pdfs.push(name);
      }
    }
  } finally { await browser.close(); }
  const python = process.env.TAFFISH_PDF_PYTHON || "python3";
  record.audit = JSON.parse(execFileSync(python, ["-B", "-c", inspect, ...record.pdfs.map(n => path.join(out, n))]));
  assert.equal(record.audit.results.length, 8);
  for (const r of record.audit.results) {
    assert.deepEqual(r.labels, ["1.3", "1.4", "1.5", "1.6"], r.file);
    assert.equal(r.overlaps, 0, r.file + " overprinted glyphs: " + JSON.stringify(r.examples));
  }
  assert.deepEqual(record.remote, []);
  assert.deepEqual(record.errors, []);
  record.pass = true;
}

run().catch(error => { record.failure = error.stack; process.exitCode = 1; }).finally(() => {
  fs.writeFileSync(path.join(out, "receipt.json"), JSON.stringify(record, null, 2), {flag: "wx"});
  console.log(record);
});
