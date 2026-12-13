// Offline conformance test for tests/browser/journey.toml. No changes to generated HTML.
// APP/bin/report-render new --example presentation --outdir ROOT/demo
// ... render --spec tests/browser/journey.toml --root ROOT/demo --outdir ROOT/delivery --validate
// node tests/browser-journey.cjs ROOT NEW_RECEIPTS [chromium|firefox|webkit]
const fs=require("node:fs"), path=require("node:path"), crypto=require("node:crypto");
const assert=require("node:assert/strict");
const {pathToFileURL}=require("node:url");
const engine=process.argv[4]||"chromium";
const browserType=require("playwright")[engine];
const input=path.resolve(process.argv[2]), out=path.resolve(process.argv[3]);
fs.mkdirSync(out);
const hash=file=>crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const rec={driver:hash(__filename),fixture:hash(path.join(__dirname,"browser/journey.toml")),
  engine,version:null,node:process.version,playwright:require("playwright/package.json").version,
  viewport:{width:1440,height:900},offline:engine!=="webkit",tests:[],failures:[],screenshots:{},errors:[],network:[]};
const selector=action=>'[data-trr-action="'+action+'"]';
const sleepFrames=p=>p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok())))));
async function test(browser,edition,lang) {
  const html=path.join(input,"delivery",edition,"report.html");
  const item={edition,lang,sha256:hash(html)};
  rec.tests.push(item);
  const ctx=await browser.newContext({viewport:rec.viewport,offline:rec.offline,reducedMotion:"reduce",colorScheme:"light"});
  await ctx.route(/^https?:/,route=>{rec.network.push(route.request().url());return route.abort()});
  const p=await ctx.newPage();
  p.setDefaultTimeout(12000);
  // Register a separate matchMedia observer before the application does. On a real
  // breakpoint change, start a page visit in the very same frame before refresh.
  await p.addInitScript(()=>{
    const media=matchMedia("(max-width: 840px), (max-height: 600px)");
    media.addEventListener("change",()=>{
      if (!window.testAction) return;
      const show=document.querySelector(".trr-show");
      show.querySelector('[data-trr-action="'+window.testAction+'"]').click();
      window.testAction=null;
      window.testTransition={pending:show.dataset.loading,shown:show.dataset.slide,compact:media.matches};
    });
  });
  p.on("requestfailed",r=>rec.network.push(r.url().slice(0,100)));
  const check=(tag,value,expected=true)=>{
    try {assert.deepEqual(value,expected);}
    catch {rec.failures.push({edition,lang,tag,value,expected})}
  };
  p.on("pageerror",e=>rec.errors.push(String(e)));
  p.on("console",m=>{if(m.type()==="error")rec.errors.push(m.text().slice(0,300))});
  const click=key=>p.locator(selector(key)).click();
  const snap=async key=>{
    if(edition!=="main" || (lang!=="en" && key!=="table")) return;
    const file=lang+"-"+key+".png";
    await p.screenshot({path:path.join(out,file)});
    rec.screenshots[file]=hash(path.join(out,file));
  };
  const wait=async(slide,deck="brief")=>{
    await p.locator('.trr-show:not([hidden]):not([data-loading])[data-deck="'+deck+'"][data-slide="'+slide+'"]').waitFor();
    await sleepFrames(p);
  };
  const state=()=>p.evaluate(()=>{
    const show=document.querySelector(".trr-show");
    return {lang:document.documentElement.dataset.lang,deck:show.dataset.deck,
      selected:show.querySelector("select[data-trr-deck]").value,slide:show.dataset.slide,
      title:show.querySelector(".trr-page h2")?.innerText,
      backDisabled:show.querySelector('[data-trr-action="back"]').disabled,
      pending:show.dataset.loading||null};
  });
  // Both events invoke native UI handlers synchronously, without changing renderer APIs or HTML.
  const interrupt=async mode=>{
    const before=await state();
    const between=await p.evaluate(mode=>{
      const show=document.querySelector(".trr-show");
      const change=(control,value)=>{
        control.value=value;
        control.dispatchEvent(new Event("change",{bubbles:true}));
      };
      if(mode==="deck") change(show.querySelector("select[data-trr-deck]"),"other");
      else show.querySelector(mode==="back"?'[data-trr-action="back"]':'[data-trr-action="next"]').click();
      const pending=show.dataset.loading, shown=show.dataset.slide;
      const other=document.documentElement.dataset.lang==="zh"?"en":"zh";
      show.querySelector('[data-trr-action="language"][data-trr-lang="'+other+'"]').click();
      return {pending,shown};
    },mode);
    await sleepFrames(p);
    await p.locator(".trr-show:not([data-loading])").waitFor();
    const after=await state();
    return {before,between,after};
  };
  const resizeVisit=async(action,width)=>{
    await p.evaluate(key=>{window.testAction=key;window.testTransition=null;},action);
    await p.setViewportSize({width,height:900});
    await p.waitForFunction(()=>window.testTransition && !document.querySelector(".trr-show").dataset.loading);
    await sleepFrames(p);
    return {between:await p.evaluate(()=>window.testTransition),after:await state()};
  };
  const start=async()=>{
    await p.goto(pathToFileURL(html).href);
    await p.locator('[data-lang-toggle="'+lang+'"]').click();
    await click("start");await wait("contents");
  };
  try{
    await start();
    item.agenda={bodyImages:await p.locator(".trr-page img").count(),buttons:await p.locator(selector("agenda")).count()};
    const locale=(zh,en)=>lang==="zh"?zh:en;
    const unit=locale("时长 (秒)","Duration (seconds)");
    const group=locale("组别","Group");
    check("agenda artwork",item.agenda.bodyImages,1);
    check("chapter link",item.agenda.buttons,1);
    if(item.agenda.bodyImages) {
      const art=p.locator(".trr-page img").first();
      check("agenda alt",await art.getAttribute("alt"),locale("目录插图","Contents illustration"));
      check("agenda decoded and visible",await art.evaluate(e=>e.naturalWidth===500 && e.offsetHeight>0 && e.offsetWidth>0));
    }
    await snap("agenda");
    await p.keyboard.press("g");
    const thumb=p.locator('[data-trr-action="thumbnail"][data-page="contents"] img');
    item.agenda.thumbnailWidth=await thumb.evaluate(async e=>{await e.decode();return e.naturalWidth});
    check("thumbnail width",item.agenda.thumbnailWidth,500);
    await snap("picker");
    await p.keyboard.press("Escape");
    await p.locator(".trr-picker").waitFor({state:"hidden"});
    await p.locator(selector("agenda")).first().click();await wait("compare");
    item.table=await p.locator(".trr-page").evaluate(e=>({
      text:e.innerText,headers:[...e.querySelectorAll("th")].map(n=>n.innerText),
      cells:[...e.querySelectorAll("td")].map(n=>n.innerText),
      targets:[...e.querySelectorAll("a,button")].map(n=>n.getAttribute("href")||n.innerText)
    }));
    item.backAfterNormalVisit=(await state()).backDisabled;
    check("headers",item.table.headers,[group,unit]);
    check("rows",item.table.cells,["A","90","B","120"]);
    check("visit creates one history entry",item.backAfterNormalVisit,false);
    await snap("table");
    const citations=p.locator('.trr-page a[data-trr-action="citation"]');
    check("citations",await citations.allTextContents(),["[42]","[9]"]);
    check("citation destinations",item.table.targets.filter(s=>s.startsWith("#")),["#trr-reference-page_source","#trr-reference-table_source"]);
    if(await citations.count()===2) {
      await p.locator('[data-trr-action="source"][data-component="series"]').focus();
      await p.keyboard.press("Tab");
      check("tab reaches page citation",await p.evaluate(()=>document.activeElement.getAttribute("href")),"#trr-reference-page_source");
      await p.keyboard.press("Enter");
      await p.waitForFunction(()=>document.activeElement.id==="trr-reference-page_source");
      await sleepFrames(p);
      item.focusedPageRef=await p.evaluate(()=>document.activeElement.innerText);
      check("reader focus",item.focusedPageRef,locale("放映页另用的摘要来源（合成题录）","Slide-only summary source (synthetic citation)"));
      check("citation in view",await p.evaluate(()=>{const r=document.activeElement.getBoundingClientRect();return r.y>=0&&r.bottom<=innerHeight+1}));
      await snap("page-ref");
      await p.locator(".trr-launch "+selector("resume")).click();await wait("compare");
      check("resume keeps history",(await state()).backDisabled,false);
      await citations.last().click();
      await p.waitForFunction(()=>document.activeElement.id==="trr-reference-table_source");
      await p.locator(".trr-launch "+selector("resume")).click();await wait("compare");
    }
    await p.locator('[data-trr-action="source"][data-component="series"]').click();
    await p.waitForFunction(()=>document.activeElement.id==="series");
    item.reader=await p.locator("#series").evaluate(e=>({
      headers:[...e.querySelectorAll("th")].map(n=>n.innerText),
      glossary:e.querySelector(".trr-columns").innerText,
      links:[...e.querySelectorAll(".trr-links a")].map(n=>n.hash),
    }));
    await sleepFrames(p);
    item.reader.resumeCount=await p.locator(selector("resume")+":visible").count();
    check("one visible resume control",item.reader.resumeCount,1);
    check("reader unit",item.reader.glossary.includes(unit));
    item.reader.pageRef=await p.locator("#trr-reference-page_source").evaluate(e=>[e.value,e.innerText]);
    await snap("reader");
    await p.locator("#series .trr-links a").click();
    await p.waitForURL("**#trr-reference-table_source");
    item.reader.componentRef=await p.locator("#trr-reference-table_source").evaluate(e=>[e.value,e.innerText]);
    await snap("refs");
    await p.locator("[data-trr-return]").click();
    await p.locator("#series .trr-sources summary").click();
    const download=p.waitForEvent("download");
    await p.locator("#series [data-trr-download]").click();
    const file=await download;
    item.download={name:file.suggestedFilename(),sha256:hash(await file.path())};
    assert.equal(item.download.sha256,hash(path.join(input,"demo/support/observations/paired_group_comparison_with_a_long_stable_identifier_for_narrow_screen_layout_checks/observations.tsv")));
    await p.locator(".trr-launch "+selector("resume")).click();await wait("compare");
    item.resumed=await state();
    await click("next");await wait("noted");
    item.strip=await p.locator(".trr-strip").innerText();
    check("strip headers",await p.locator(".trr-strip dt").allTextContents(),[group,unit,group,unit]);
    check("strip cells",await p.locator(".trr-strip dd").allTextContents(),["A","90","B","120"]);
    await snap("strip");
    await p.locator(".trr-show [data-trr-deck]").selectOption("other");
    await wait("intro","other");
    item.cover=await p.locator(".trr-page img").evaluate(e=>({width:e.naturalWidth,alt:e.alt}));
    check("cover",item.cover,{width:500,alt:locale("封面插图","Cover illustration")});
    await snap("cover");
    await start();
    item.normal=await state();
    await click("next");await wait("compare");
    await p.locator(selector("language")+"[data-trr-lang="+locale("en","zh")+"]").click();
    await wait("compare");
    item.afterNormalLanguage=await state();
    check("same slide after language change",item.afterNormalLanguage,{...item.normal,lang:locale("en","zh"),
      slide:"compare",title:locale("Compare records","比较记录"),backDisabled:false});
    await click("back");await wait("contents");
    await start();
    item.visitRace=await interrupt("visit");
    await snap("race-visit");
    check("interrupt started",item.visitRace.between,{pending:"compare",shown:"contents"});
    check("visit after language change",item.visitRace.after,{lang:locale("en","zh"),deck:"brief",selected:"brief",slide:"compare",title:locale("Compare records","比较记录"),backDisabled:false,pending:null});
    if (!item.visitRace.after.backDisabled) {
      item.backRace=await interrupt("back");
      check("back interrupted",item.backRace.between,{pending:"contents",shown:"compare"});
      check("back consumes exactly one visit",item.backRace.after,item.normal);
    }
    await start();
    item.deckRace=await interrupt("deck");
    await snap("race-deck");
    check("deck switch started",item.deckRace.between,{pending:"intro",shown:"contents"});
    check("deck after language change",item.deckRace.after,{lang:locale("en","zh"),deck:"other",selected:"other",slide:"intro",title:locale("Another deck","第二方案"),backDisabled:true,pending:null});
    await start();
    item.resizeVisit=await resizeVisit("next",390);
    check("real narrow transition",item.resizeVisit.between,{pending:"compare",shown:"contents",compact:true});
    check("compact visit",item.resizeVisit.after,{...item.normal,title:locale("比较记录","Compare records"),slide:"compare",backDisabled:false});
    if (!item.resizeVisit.after.backDisabled) {
      await click("inspect");
      await p.waitForFunction(()=>document.activeElement.id==="scores");
      await sleepFrames(p);
      const floating=p.locator('.trr-quick [data-trr-action="resume"]');
      check("narrow floating resume reachable",await floating.isVisible());
      await floating.click();
      await wait("compare");
      await snap("narrow");
      item.resizeBack=await resizeVisit("back",1440);
      check("real wide transition",item.resizeBack.between,{pending:"contents",shown:"compare",compact:false});
      check("wide back",item.resizeBack.after,item.normal);
    }
    item.observed={
      slideSourceShown:/\[42\]|summary source|摘要来源/.test(item.table.text),
      headerUnitShown:item.table.headers.some(h=>/秒|seconds/.test(h)),
      agendaImageShown:item.agenda.bodyImages>0,
      visitInterrupted:item.visitRace.between.pending==="compare",
      visitHistoryKept:!item.visitRace.after.backDisabled,
      deckInterrupted:item.deckRace.between.pending==="intro",
      selectedDeckKept:item.deckRace.after.deck==="other" && item.deckRace.after.slide==="intro",
      currentTitleLocalized:item.deckRace.after.title===(lang==="zh"?"Contents":"目录") || item.deckRace.after.title===(lang==="zh"?"Another deck":"第二方案")
    };
    console.log(edition,lang,item.observed);
  }finally{await ctx.close()}
}
(async()=>{
  let b;
  try{
    const executablePath=process.env.TAFFISH_TEST_BROWSER || (engine==="chromium" && process.platform==="darwin"?"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome":undefined);
    b=await browserType.launch({headless:true,executablePath});
    rec.version=b.version();
    for(const edition of ["main","full"])for(const lang of ["zh","en"]) await test(b,edition,lang);
    assert.deepEqual(rec.network,[]);assert.deepEqual(rec.errors,[]);
    rec.probe="completed";
    rec.result=rec.failures.length?"FAIL":"PASS";
    if(rec.failures.length){console.error(rec.failures);process.exitCode=1}
  }catch(e){rec.probe="incomplete";rec.result="FAIL";rec.error=String(e.stack);console.error(e);process.exitCode=1}
  finally{await b?.close();fs.writeFileSync(path.join(out,"results.json"),JSON.stringify(rec,null,2)+"\n",{flag:"wx"})}
})();
