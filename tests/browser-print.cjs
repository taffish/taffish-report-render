/* Standalone offline Chrome A4 regression. Run with a new output directory.
 * Requires Playwright and a Python with pypdf for the PDF assertions. */
const fs = require("node:fs");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const {createHash} = require("node:crypto");
const {pathToFileURL} = require("node:url");
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const dir = path.resolve(process.argv[2]);
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const save = (name, body) => fs.writeFileSync(path.join(dir, name), body, {flag:"wx"});
const app = path.resolve(__dirname, "..");
const source = "Anonymous/Rows.tsv";
const rows = Array.from({length:88}, (_, i) => ["Row" + String(i).padStart(3, "0"),
  "Test" + i + "Q".repeat(73) + "end", hash("synthetic" + i), "End" + i]);
const spec = {schema_version:"0.2", template:"taffish-flow-report", languages:["zh","en"],
  language_default:"en", project:{title:{en:"Print regression",zh:"打印回归"}},
  sections:[{id:"test",title:{en:"Tables",zh:"表格"},components:[
    {type:"table_preview", id:"long", title:{en:"Results",zh:"结果"}, source, preview_rows:3, default_state:"collapsed"},
    {type:"table_preview", id:"tiny", title:{en:"Excerpt",zh:"节选"}, source, embed_full:false, preview_rows:2},
    {type:"native_subreport", id:"entry", title:{en:"Detail",zh:"详情"},detail_id:"detail",path:"child.html",embed_policy:"always"}
  ]}]};
async function run() {
  fs.mkdirSync(dir);
  fs.mkdirSync(path.join(dir,"Anonymous"));
  save(source, [["RecordKey","LongValue","Checksum","Tail"], ...rows].map(x=>x.join("\t")).join("\n")+"\n");
  const child = "<!doctype html><html><body>Offline</body></html>";
  save("child.html", child);
  save("report.json",JSON.stringify(spec));
  const file = path.join(dir,"out","report.html");
  execFileSync(path.join(app,"bin/report-render"), ["render","--spec",path.join(dir,"report.json"),
    "--root",dir,"--out",file,"--validate"], {
    env:{...process.env,PYTHONPATH:path.join(app,"python"),PYTHONDONTWRITEBYTECODE:"1"},stdio:"inherit"});
  const browser = await chromium.launch({headless:true, executablePath:process.env.TAFFISH_TEST_BROWSER});
  const receipt = {browser:browser.version(),html:hash(fs.readFileSync(file)),errors:[],runs:[]};
  try {
    const context = await browser.newContext({offline:true, reducedMotion:"reduce"});
    await context.route(/^https?:/,r=>{receipt.errors.push(r.request().url());return r.abort();});
    const page = await context.newPage();
    page.on("pageerror",e=>receipt.errors.push(e.message));
    for (const lang of ["en","zh"]) {
      await page.goto(pathToFileURL(file).href);
      await page.locator('[data-lang-toggle="'+lang+'"]').click();
      if(lang==="zh") {
        await page.locator("#long summary").click();
        await page.locator("#long [data-table-toggle]").click();
        await page.locator("#long [data-table-search]").fill("Row087");
      }
      const visible = () => page.locator("#long tr[data-table-row]:visible").count();
      const before = await visible();
      await page.emulateMedia({media:"print"});
      await page.evaluate(()=>document.fonts.ready);
      const state = await page.evaluate(()=>{
        const found = s=>[...document.querySelectorAll(s)];
        const tables = found(".table-wrap");
        return {
          controls:found(".table-toolbar,.table-usage-note,.table-source-link,.table-scroll-controls,.table-summary-badge,.subreport-actions").filter(x=>x.offsetHeight).length,
          overflow:tables.filter(x=>x.scrollWidth>x.clientWidth+1 || x.scrollHeight>x.clientHeight+1).length,
          rows:tables.map(x=>[...x.querySelectorAll("tbody tr")].filter(r=>r.offsetHeight).length),
          summary:[...tables.at(-1).querySelectorAll("tbody td")].map(c=>c.innerText)
        };
      });
      const bytes = await page.pdf({format:"A4",printBackground:true,
        margin:{top:"12mm",bottom:"12mm",left:"12mm",right:"12mm"}});
      save(lang+".pdf",bytes);
      await page.emulateMedia({media:"screen"});
      receipt.runs.push({lang,before,state,after:await visible(),pdf:hash(bytes)});
    }
    save("receipt.json",JSON.stringify(receipt,null,2));
    assert.deepEqual(receipt.errors,[]);
    for (const {lang,before,state,after} of receipt.runs) {
      assert.equal(before,lang==="zh"?1:0);
      assert.equal(before,after);
      assert.equal(state.controls,0);
      assert.equal(state.overflow,0);
      assert.deepEqual(state.rows,[rows.length,2,1]);
      assert.equal(state.summary[6],hash(child));
    }
  } finally { await browser.close(); }
  execFileSync(process.env.TAFFISH_PDF_PYTHON || "python3", ["-B",
    path.join(__dirname,"browser","check-print.py"),dir], {stdio:"inherit"});
}
run().catch(error=>{console.error(error);process.exitCode=1;});
