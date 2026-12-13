// node tests/browser-igv.cjs REAL-RUN-OUT NEW-RECEIPT-DIR
// Real component fixture only. No HTTP, server, script injection or source files next to the HTML.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {execFileSync} = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const {pathToFileURL} = require("node:url");
const playwright = require("playwright");
const [real, out] = process.argv.slice(2).map(p => path.resolve(p));
const fixture = path.join(real, "component-regression/component-igv-report");
const sha = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const engine = process.env.TAFFISH_TEST_ENGINE || "chromium";
const executablePath = process.env.TAFFISH_TEST_BROWSER ||
  (engine === "chromium" && process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined);
const rec = {engine, checks: [], remote: [], errors: [], downloads: {}, started: new Date(), driver: sha(fs.readFileSync(__filename))};
fs.mkdirSync(out);
const isolated = path.join(out, "single");

// Exercise the opt-in boundary, *not* a successful network connection.
// The local display uses the real fixture above, the extra card is a UI contract probe.
async function checkExternal(p, spec) {
  const extra = `
[[sections.components]]
type = "genome_browser"
id = "named"
viewer_modes = ["embedded", "linked"]
genome = "hg38"
locus = "chr1:1-1000"
title.zh = "外部资源"
title.en = "External resources"
[[sections.components.tracks]]
name = "External track"
url = "https://example.invalid/track.bed"
index_url = "https://example.invalid/track.idx"
`;
  const source = path.join(out, "mixed.toml");
  const file = path.join(out, "mixed", "report.html");
  fs.writeFileSync(source, spec + extra, {flag: "wx"});
  execFileSync(path.resolve(__dirname, "../bin/report-render"),
    ["render", "--spec", source, "--root", path.join(fixture, "source"), "--out", file, "--validate"],
    {env: {...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONPATH: path.resolve(__dirname, "../python")}});
  rec.mixed = sha(fs.readFileSync(file));
  await p.goto(pathToFileURL(file).href);
  const named = p.locator("#named");
  const load = named.locator("[data-genome-load]");
  await p.locator("#igv-browser canvas:visible").first().waitFor();
  await load.waitFor();
  await named.locator("[data-genome-browser-mode=linked]").click();
  assert.equal(await load.count(), 0);
  const links = named.locator(".genome-browser-fallback-track a");
  assert.deepEqual(await links.evaluateAll(nodes => nodes.map(a => [a.href, a.hasAttribute("download")])),
    [["https://example.invalid/track.bed", false], ["https://example.invalid/track.idx", false]]);
  await named.locator("[data-genome-browser-mode=embedded]").click();
  await load.waitFor();
  assert.deepEqual(rec.remote, []);
  rec.optInBlocked = [];
  const [request] = await Promise.all([p.waitForRequest(/^https?:/), load.click()]);
  assert.equal(new URL(request.url()).hostname, "igv.org");
  await named.locator("[data-genome-browser-mode=linked]").click();
  await named.locator(".genome-browser-fallback-track").waitFor();
  assert.equal(await named.locator("canvas").count(), 0);
  assert.ok(await p.locator("#igv-browser canvas:visible").count() >= 2);
  rec.checks.push("external links intact; named lookup attempted only after opt-in, blocked offline");
}

async function run() {
  fs.mkdirSync(isolated);
  const file = path.join(isolated, "report.html");
  fs.copyFileSync(path.join(fixture, "04_reports/taffish_report.html"), file, fs.constants.COPYFILE_EXCL);
  rec.html = sha(fs.readFileSync(file));
  const browser = await playwright[engine].launch({headless: true, executablePath});
  rec.browser = browser.version();
  try {
    const c = await browser.newContext({offline: engine !== "webkit", serviceWorkers: "block",
      viewport: {width: 1440, height: 980}, reducedMotion: "reduce"});
    c.setDefaultTimeout(20000);
    c.on("request", r => {
      if (/^https?:/.test(r.url())) (rec.optInBlocked || rec.remote).push(new URL(r.url()).hostname);
    });
    await c.route(/^https?:/, r => r.abort());
    const p = await c.newPage();
    p.on("pageerror", e => rec.errors.push(e.message));
    await p.goto(pathToFileURL(file).href);
    const card = p.locator("#igv-browser");
    const stage = card.locator("[data-genome-browser-stage]");
    const mode = m => card.locator("[data-genome-browser-mode=" + m + "]");
    const snap = name => card.screenshot({path: path.join(out, name + ".png")});
    async function live() {
      await stage.locator("canvas:visible").first().waitFor();
      await p.waitForFunction(() => !document.querySelector(".genome-browser-live-loading"));
      assert.equal(await mode("embedded").getAttribute("aria-pressed"), "true");
      assert.ok(await stage.locator("canvas:visible").count() >= 2);
      assert.equal(await stage.locator(".genome-browser-fallback-panel").count(), 0);
    }
    await live();
    const search = stage.locator(".igv-search-input");
    await stage.scrollIntoViewIfNeeded();
    // IGV uses a shadow root. Resolve the input with a Playwright locator.
    async function waitForLocus(expected) {
      const deadline = Date.now() + 20000;
      do {
        rec.search = await search.inputValue();
        if (rec.search === expected) return;
        await p.evaluate(() => new Promise(requestAnimationFrame));
      } while (Date.now() < deadline);
      assert.equal(rec.search, expected);
    }
    await waitForLocus("chrI:1-5,000");
    await search.fill("chrI:400-1500");
    await search.press("Enter");
    await waitForLocus("chrI:400-1,500");
    rec.checks.push("live and zoom");
    await snap("live");
    await mode("linked").click();
    const panel = stage.locator(".genome-browser-fallback-panel");
    await snap("linked");
    assert.equal(await mode("linked").getAttribute("aria-pressed"), "true");
    assert.equal(await stage.locator("canvas").count(), 0);
    assert.equal(await panel.locator("a").count(), 4);
    assert.equal(await panel.locator("dd").first().textContent(), "linked");
    await panel.locator("summary").click();
    const config = JSON.parse(await panel.locator("code").textContent());
    const original = JSON.parse(await card.locator("[data-genome-browser-payload]").textContent());
    assert.deepEqual(config, original.options);
    await panel.locator("summary").click();
    await p.locator("[data-lang-toggle=en]").click();
    assert.match(await panel.innerText(), /IGV review configuration/);
    assert.match(await card.locator("[data-genome-browser-status]").innerText(), /Linked/);
    rec.checks.push("localized linked mode and original configuration");
    const spec = fs.readFileSync(path.join(fixture, "report.full.toml"), "utf8");
    const sources = Array.from(spec.matchAll(/^(?:source|reference_fasta|reference_index) = "([^"]+)"/gm), m => m[1]);
    assert.equal(sources.length, 4);
    for (const [area, links, paths] of [["panel", panel.locator("a"), sources],
      ["side", card.locator(".genome-track-card a"), sources.slice(2)]]) {
      assert.equal(await links.count(), paths.length);
      for (const [i, rel] of paths.entries()) {
        const expected = sha(fs.readFileSync(path.join(fixture, "source", rel)));
        const link = links.nth(i);
        assert.equal(await link.getAttribute("download"), path.basename(rel));
        const [item] = await Promise.all([p.waitForEvent("download"), link.click()]);
        assert.equal(item.suggestedFilename(), path.basename(rel));
        const actual = sha(fs.readFileSync(await item.path()));
        assert.equal(actual, expected);
        rec.downloads[area + "/" + rel] = actual;
      }
    }
    rec.checks.push("all six downloads match file names and bytes");
    await mode("embedded").click();
    await live();
    await mode("linked").click();
    await mode("embedded").click();
    await live();
    assert.equal(await stage.locator(".genome-browser-live-host").count(), 1);
    assert.equal(c.pages().length, 1);
    rec.checks.push("repeated reopen");
    assert.deepEqual(rec.remote, []);
    assert.deepEqual(rec.errors, []);
    rec.checks.push("zero remote attempts and page errors");
    await checkExternal(p, spec);
  } finally {
    await browser.close();
  }
}

run().catch(error => { rec.errors.push(String(error.stack)); }).finally(() => {
  rec.finished = new Date();
  rec.pass = !rec.remote.length && !rec.errors.length && rec.checks.length === 6;
  fs.writeFileSync(path.join(out, "receipt.json"), JSON.stringify(rec, null, 2), {flag: "wx"});
  console.log(JSON.stringify(rec));
  if (!rec.pass) process.exitCode = 1;
});
