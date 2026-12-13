/* Run with Playwright and a real installed browser. Arguments:
 * demo/OUTPUT long/OUTPUT NEW-DIR   (see prepare-presentation-browser.py).
 * The standalone copies below intentionally have no sibling source assets. */
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const {pathToFileURL} = require("node:url");
const playwright = require("playwright");
const [demo, long, out] = process.argv.slice(2).map(p => path.resolve(p));
const engine = process.env.TAFFISH_TEST_ENGINE || "chromium";
const executablePath = process.env.TAFFISH_TEST_BROWSER ||
  (engine === "chromium" && process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined);
const checks = [], errors = [], remote = [];
const short = 9000;

function standalone(src, name) {
  const dir = path.join(out, name);
  fs.mkdirSync(dir);
  const file = path.join(dir, "report.html");
  fs.copyFileSync(src, file, fs.constants.COPYFILE_EXCL);
  return pathToFileURL(file).href;
}

async function run() {
  fs.mkdirSync(out, {recursive: false});
  const fixture = path.join(out, "synthetic");
  execFileSync(process.env.PYTHON || "python3", ["-B", path.join(__dirname, "test_reader_details.py"), "--fixture", fixture],
    {env: {...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONPATH: path.resolve(__dirname, "../python")}});
  const assets = standalone(path.join(fixture, "rendered/report.html"), "reader");
  const main = standalone(path.join(demo, "main/report.html"), "main");
  const full = standalone(path.join(demo, "full/report.html"), "full");
  const large = standalone(path.join(long, "full/report.html"), "long-full");
  const brief = standalone(path.join(long, "main/report.html"), "long-main");
  const browser = await playwright[engine].launch({headless: true, executablePath});
  try {
    const context = await browser.newContext({
      // WebKit's offline emulation also disables file: navigation. Network
      // requests are blocked and asserted separately for every engine.
      viewport: {width: 1360, height: 850}, colorScheme: "light", reducedMotion: "reduce", offline: engine !== "webkit",
    });
    context.setDefaultTimeout(short);
    context.on("page", p => p.on("pageerror", error => errors.push(error.message)));
    await context.route(/^https?:/, route => {remote.push(route.request().url()); return route.abort();});
    await context.addInitScript(() => {
      for (const key of ["localStorage","sessionStorage"]) {
        Object.defineProperty(window, key, {configurable: true, get() {throw new Error("Storage blocked");}});
      }
      const getter = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, "textContent") ||
        Object.getOwnPropertyDescriptor(Node.prototype, "textContent");
      window.trrReads = 0;
      Object.defineProperty(HTMLScriptElement.prototype, "textContent", {...getter, get() {
        if (this.nodeType === 1 && this.hasAttribute("data-trr-block")) window.trrReads++;
        return getter.get.call(this);
      }});
    });
    const page = await context.newPage();
    const capture = name => page.screenshot({path: path.join(out, name + ".png")});
    const check = async (name, fn) => {
      await fn();
      assert.deepEqual(errors, []);
      assert.deepEqual(remote, []);
      checks.push(name);
    };
    const width = async () => {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert(overflow <= 1, "page overflows by " + overflow);
    };
    const visit = async (host, id, expected) => {
      const popup = host.waitForEvent("popup");
      await host.locator('[data-open-subreport="' + id + '"]').click();
      const detail = await popup;
      await detail.locator(expected).first().waitFor();
      return detail;
    };

    await check("body headings, section/component jumps and return focus", async () => {
      await page.goto(assets);
      assert.equal(await page.locator("#second h3[data-trr-depth]").count(), 1);
      assert.equal(await page.locator(".trr-guide a").count(), 1);
      for (const selector of [".trr-guide a", "#first .trr-links a", "#scores .trr-links a"]) {
        const target = await page.locator(selector).getAttribute("href");
        await page.locator(selector).click();
        await page.waitForURL("**" + target);
      }
      for (const id of ["scores","first",""]) {
        await page.locator("[data-trr-return]").click();
        assert.equal(new URL(page.url()).hash, id ? "#" + id : "");
      }
      assert(await page.locator(".trr-guide a").evaluate(a => a === document.activeElement));
      await page.locator(".trr-material-index > summary").click();
      await page.locator(".trr-material-index details > summary").first().click();
      await page.locator(".trr-material-index a").first().click();
      await page.waitForURL("**#table");
      assert(await page.locator("#table [data-trr-download]").isVisible());
      await page.locator("[data-trr-return]").click();
      await page.locator("#table .trr-sources summary").click();
      await page.locator(".trr-material-index > summary").click();
      await page.evaluate(() => window.scrollTo(0,0));
      await width();
      await capture("guide");
    });
    await check("dark/system/light, local brand, language variants, lightbox and legend", async () => {
      await page.emulateMedia({colorScheme:"dark"});
      await page.waitForSelector('html[data-theme="dark"]');
      assert(await page.locator('[data-trr-logo="dark"]').isVisible());
      assert(!(await page.locator('[data-trr-logo="light"]').isVisible()));
      const image = page.locator("#scores img");
      const before = await image.getAttribute("src");
      assert.equal(await image.getAttribute("alt"), "中文图");
      await page.locator("#scores .plot-image-button").click();
      await page.locator("[data-image-zoom-in]").click();
      await page.evaluate(() => window.TrrReader.language("en"));
      const after = await image.getAttribute("src");
      assert.notEqual(before, after);
      assert.equal(await page.locator("[data-image-modal-img]").getAttribute("src"), after);
      assert.equal(await page.locator("[data-image-modal-img]").getAttribute("alt"), "English chart");
      await page.locator("[data-image-fit-reset]").click();
      await page.keyboard.press("Escape");
      assert.match(await page.locator("#scores .trr-legend").innerText(), /No group/);
      await capture("dark-figure");
      await page.locator('[data-trr-mode="light"]').click();
      assert(await page.locator('[data-trr-logo="light"]').isVisible());
      await page.locator('[data-lang-toggle="zh"]').click();
      assert.equal(await image.getAttribute("src"), before);
    });
    await check("single table preview/search/sort, bilingual metadata and byte-identical download", async () => {
      assert.equal(await page.locator("#table table").count(), 1);
      assert.match(await page.locator(".trr-scope").innerText(), /1.*2/);
      assert.match(await page.locator(".trr-columns").innerText(), /比较基线/);
      await page.locator("#table [data-table-toggle]").click();
      await page.locator("#table [data-table-search]").fill("B");
      await page.waitForFunction(() => Array.from(document.querySelectorAll("#table tbody tr"))
        .filter(row => row.offsetHeight).length === 1);
      await page.locator("#table [data-table-search]").fill("");
      await page.locator('#table [data-table-sort="1"]').click();
      await page.locator("#table .trr-sources summary").click();
      await page.locator("#table [data-trr-copy]").click();
      await page.locator("#table [role=status]").waitFor();
      const download = page.waitForEvent("download");
      await page.locator("#table [data-trr-download]").click();
      const file = await download;
      assert.equal(file.suggestedFilename(), "observations.tsv");
      assert.deepEqual(fs.readFileSync(await file.path()), fs.readFileSync(path.join(fixture, "source.tsv")));
      await page.setViewportSize({width: 360, height: 760});
      await page.locator("#table").evaluate(el => el.scrollIntoView({block:"start"}));
      await width();
      await capture("narrow-table");
    });
    await check("lazy opaque detail with isolated script, blocked popup hash route", async () => {
      assert.equal(await page.evaluate(() => window.trrReads), 0);
      const old = await visit(page, "old", "p:text-is('Opaque')");
      assert.equal(await old.evaluate(() => window.opaqueFixture), true);
      assert.equal(await page.evaluate(() => !!window.opaqueFixture), false);
      await old.close();
      assert((await page.evaluate(() => window.trrReads)) > 0);
      const hash = await context.newPage();
      await hash.goto(assets + "#taffish-subreport=old");
      await hash.waitForFunction(() => window.opaqueFixture);
      await hash.close();
    });
    await check("main/full citations, long paths, single language and inherited theme", async () => {
      await page.goto(main);
      assert.equal(await page.locator("#check_link").count(), 0);
      assert.equal(await page.locator("[data-trr-block]").count(), 0);
      await page.locator("#scores .trr-links a").click();
      await page.waitForURL("**#trr-reference-guide");
      await page.locator("[data-trr-return]").click();
      assert.equal(await page.locator("#scores .trr-links a").innerText(), "[1]");
      await page.locator("#spread .trr-sources summary").click();
      await page.locator("#spread").evaluate(el => el.scrollIntoView({block:"start"}));
      await width();
      await capture("narrow-materials");
      await page.setViewportSize({width:1360,height:850});
      await page.goto(full);
      assert.equal(await page.locator("#scores .trr-links a").innerText(), "[1]");
      assert.match(await page.locator("#check_link .trr-detail-language").innerText(), /zh/);
      await page.locator('[data-trr-mode="light"]').click();
      await page.locator('[data-lang-toggle="en"]').click();
      const child = await visit(page, "check_link", "#observations");
      assert.equal(await child.locator("html").getAttribute("data-lang"), "zh");
      assert.equal(await child.locator("html").getAttribute("data-theme"), "light");
      await child.close();
    });
    await check("hidden body figures, native deduplication, direct 8 + nested 3, each unique detail opens", async () => {
      await page.goto(brief);
      assert.equal(await page.locator(".plot-card").count(), 216);
      assert.equal(await page.locator(".subreport-card").count(), 0);
      assert.equal(await page.locator(".section-nav [href^='#window']").count(), 0);
      await page.goto(large);
      assert.equal(await page.locator(".plot-card").count(), 216);
      await page.waitForFunction(() => [...document.querySelectorAll(".plot-card img")].every(img => img.naturalWidth > 0));
      assert.equal(await page.locator(".subreport-card").count(), 8);
      assert.equal(await page.evaluate(() => window.trrReads), 0);
      const index = await page.locator("#embedded-subreports-data").evaluate(x => JSON.parse(x.textContent));
      assert.equal(index.length, 8);
      assert(index.every(e => e.mode === "native" && !("html" in e)));
      assert(index[0].parts.some(part => index[1].parts.includes(part)));
      assert.match(await page.locator(".trr-detail-summary").innerText(), /11.*\s+.*8/);
      await page.locator('[data-lang-toggle="en"]').click();
      for (let n = 1; n <= 8; n++) {
        const child = await visit(page, "link" + n, "#observations");
        assert.equal(await child.locator("html").getAttribute("data-lang"), n === 8 ? "en" : "zh");
        if (n === 1) {
          for (let k = 9; k <= 11; k++) {
            const grandchild = await visit(child, "link" + k, "#observations");
            await grandchild.close();
          }
        }
        await child.close();
      }
      await page.emulateMedia({media: "print"});
      assert.equal(await page.locator(".plot-card:visible").count(), 216);
      await page.emulateMedia({media: "screen"});
      await width();
    });
    await check("damaged block fails closed before detail scripts execute", async () => {
      await page.goto(assets);
      await page.evaluate(() => document.querySelector("[data-trr-block]").textContent = "YQ==");
      const popup = await visit(page, "old", "body:has-text('校验失败')");
      assert(!(await popup.evaluate(() => window.opaqueFixture)));
      await popup.close();
    });
    await context.close();
  } finally {
    await browser.close();
    const receipt = {engine, checks, errors, remote};
    fs.writeFileSync(path.join(out,"reader-results.json"), JSON.stringify(receipt,null,2) + "\n", {flag:"wx"});
    console.log(JSON.stringify(receipt));
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
