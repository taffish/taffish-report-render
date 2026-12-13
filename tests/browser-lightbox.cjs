/* From the app root: node tests/browser-lightbox.cjs NEW-DIR
 * Real CLI, synthetic portrait, no source HTML or page style modifications. */
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
const {createHash} = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {pathToFileURL} = require("node:url");
const playwright = require("playwright");
const engine = process.env.TAFFISH_TEST_ENGINE || "chromium";
const executablePath = process.env.TAFFISH_TEST_BROWSER ||
  (engine === "chromium" && process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined);
const out = path.resolve(process.argv[2]);
const record = {engine, fits: [], navigation: [], checks: [], errors: [], requests: []};
const portrait = {width: 320, height: 568};
const landscape = {width: 568, height: 320};
const token = "UNBROKEN_" + "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".repeat(5);
const titles = {zh: "1.4 测试图文布局 " + token, en: "1.4 Exercise media layout " + token};

function render() {
  const root = path.join(out, "material"), spec = path.join(root, "lightbox.toml");
  const html = path.join(out, "report.html");
  const env = {...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONPATH: path.resolve("python")};
  execFileSync(process.env.PYTHON || "python3", ["-B", "tests/build-structured-notes-fixture.py",
    "--root", root, "--spec", path.join(root, "base.toml")], {env});
  fs.writeFileSync(spec, `schema_version = "0.2"
template = "taffish-flow-report"
languages = ["zh", "en"]
language_default = "zh"
[project]
title.zh = "大图测试"
title.en = "Lightbox test"
[[sections]]
id = "figures"
title.zh = "1. 图片"
title.en = "1. Figures"
[[sections.components]]
id = "portrait"
type = "plot_card"
layout = "media"
zoom = true
image = "03_results/figures/literature-portrait.png"
title.zh = "${titles.zh}"
title.en = "${titles.en}"
`, {flag: "wx"});
  execFileSync("bin/report-render", ["render", "--root", root, "--spec", spec, "--out", html, "--validate"], {env});
  record.html = createHash("sha256").update(fs.readFileSync(html)).digest("hex");
  return pathToFileURL(html).href;
}

async function exercise(page, url, lang) {
  await page.setViewportSize(landscape);
  await page.goto(url);
  await page.locator('[data-lang-toggle="' + lang + '"]').click();
  const title = page.locator("#image-modal-title");
  const canvas = page.locator(".image-modal-canvas");
  const image = page.locator("[data-image-modal-img]");
  const open = page.locator("#portrait .plot-zoom-link");
  const fit = page.locator("[data-image-fit-reset]");
  const plus = page.locator("[data-image-zoom-in]");
  const minus = page.locator("[data-image-zoom-out]");
  const close = page.locator(".image-modal-panel .modal-close");
  const frames = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
  const checkFit = async name => {
    await frames();
    const view = page.viewportSize();
    const [pic, box] = await Promise.all([image.boundingBox(), canvas.boundingBox()]);
    record.fits.push({lang, name, view, pic, box});
    await page.screenshot({path: path.join(out, lang + "-" + name + ".png")});
    // Relative to this full-size portrait, not a minimum imposed on small source files.
    assert(box.height >= view.height / 2 && pic.height >= view.height / 2, "toolbar crowded out portrait");
    for (const [axis, size] of [["x", "width"], ["y", "height"]]) {
      assert(pic[size] <= box[size] && box[axis] >= 0 && box[axis] + box[size] <= view[size] + 1);
      assert(Math.abs(pic[axis] + pic[size]/2 - box[axis] - box[size]/2) <= 2, "fit not centered");
    }
    assert(await title.evaluate(t => t.scrollWidth <= t.clientWidth + 1 && t.scrollHeight > t.clientHeight && t.tabIndex === 0));
    assert(await page.locator(".image-modal-panel .modal-actions > *").evaluateAll(nodes => nodes.length === 5 && nodes.every(node => {
      const r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
        node.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2));
    })), "controls outside viewport or obscured");
    assert(await minus.isDisabled());
    return pic.width;
  };
  // A tall legacy group above the article used to alternate with the
  // following section every frame even before the dialog was opened.
  const navigation = await open.evaluate(async button => {
    button.scrollIntoView({behavior: "instant", block: "center"});
    const states = [];
    for (let i = 0; i < 28; i++) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (i < 4) continue;
      states.push({
        active: document.querySelector(".section-nav [aria-current]")?.getAttribute("href"),
        top: button.getBoundingClientRect().top,
        scroll: window.scrollY
      });
    }
    return states;
  });
  record.navigation.push({lang, navigation});
  assert(navigation[0].active && navigation.every(s => s.active === navigation[0].active &&
    Math.abs(s.top - navigation[0].top) <= 1 && Math.abs(s.scroll - navigation[0].scroll) <= 1),
    "unstable legacy TOC during ordinary reading");
  await open.click();
  await page.waitForFunction(() => document.querySelector("[data-image-modal-img]").naturalWidth === 1000);
  assert.equal(await title.textContent(), titles[lang]);
  const width = await checkFit("landscape");
  const top = (await open.boundingBox()).y;
  await title.hover();
  await page.mouse.wheel(0, 18);
  await page.waitForFunction(() => document.querySelector("#image-modal-title").scrollTop > 0);
  await frames();
  await title.press("PageUp");
  await page.waitForFunction(() => document.querySelector("#image-modal-title").scrollTop === 0);
  await frames();
  await title.press("PageDown");
  await page.waitForFunction(() => document.querySelector("#image-modal-title").scrollTop > 0);
  assert(Math.abs((await open.boundingBox()).y - top) <= 1);
  assert.equal(await canvas.evaluate(c => c.scrollTop), 0);
  await plus.click();
  assert((await image.boundingBox()).width > width);
  await minus.click();
  assert.equal((await image.boundingBox()).width, width);
  for (let i = 0; i < 11; i++) await plus.click();
  assert.equal(await page.locator("[data-image-zoom-status]").innerText(), "800%");
  assert((await image.boundingBox()).width >= width * 7.9);
  await canvas.hover();
  await page.mouse.wheel(0, 90);
  await page.waitForFunction(() => document.querySelector(".image-modal-canvas").scrollTop > 0);
  assert(Math.abs((await open.boundingBox()).y - top) <= 1);
  await page.setViewportSize(portrait);
  await frames();
  assert.equal(await page.locator("[data-image-zoom-status]").innerText(), "800%");
  await fit.click();
  assert.equal(await canvas.evaluate(c => c.scrollTop), 0);
  assert((await checkFit("portrait")) > width);
  await page.setViewportSize(landscape);
  assert.equal(await checkFit("rotated-back"), width);
  await close.click();
  await open.click();
  await frames();
  assert.equal(await title.evaluate(t => t.scrollTop), 0);
  await page.keyboard.press("Escape");
  assert(await title.isHidden());
  record.checks.push(lang);
}

async function run() {
  fs.mkdirSync(out);
  const url = render();
  const browser = await playwright[engine].launch({headless: true, executablePath});
  record.browser = browser.version();
  try {
    const context = await browser.newContext({offline: engine !== "webkit", reducedMotion: "reduce"});
    context.setDefaultTimeout(8000);
    await context.route(/^https?:/, route => {record.requests.push(route.request().url()); return route.abort();});
    const page = await context.newPage();
    page.on("pageerror", e => record.errors.push(e.message));
    for (const lang of ["zh", "en"]) {
      try { await exercise(page, url, lang); }
      catch (e) { record.errors.push(lang + ": " + e.stack); }
    }
  } finally {
    fs.writeFileSync(path.join(out, "lightbox.json"), JSON.stringify(record, null, 2), {flag: "wx"});
    await browser.close();
  }
  assert.deepEqual(record.errors, []);
  assert.deepEqual(record.requests, []);
  assert.deepEqual(record.checks, ["zh", "en"]);
  console.log(engine, record.browser, "lightbox: PASS");
}
run().catch(e => { console.error(e); process.exitCode = 1; });
