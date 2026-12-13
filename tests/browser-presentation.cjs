// Run against an unmodified file from prepare-presentation-browser.py followed by render.
// node tests/browser-presentation.cjs REPORT.html OUT [--long] [--matrix] [--extras] [--fullscreen]
// --extended-cases requires browser/prepare-extended.py input; --extras adds 7 matrix sizes.
const {chromium, firefox, webkit} = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {pathToFileURL} = require("node:url");
const crypto = require("node:crypto");
const hash = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const out = path.resolve(process.argv[3]);
const input = path.resolve(process.argv[2]);
const app = process.env.TAFFISH_TEST_ENGINE || "chromium";
const long = process.argv.includes("--long");
const extended = long && process.argv.includes("--extended-cases");
const suite = process.argv.includes("--matrix");
const evidence = {engine:app, input, sha256:hash(input), driver:hash(process.argv[1]), checks:[], screenshots:[],
                  cells:[], errors:[], remote:[], requests:[], warnings:[]};
const action = key => '[data-trr-action="'+key+'"]';
const look = async (p, deck, id) => {
  const selector = '.trr-show[data-deck="'+deck+'"][data-slide="'+id+'"]:not([data-loading]):not([hidden])';
  await p.locator(selector).waitFor({timeout:/page1[46]$/.test(id)?23500:4500});
  await p.evaluate(()=>document.fonts.ready.then(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve()))));
};
const click = (p,key) => p.locator(action(key)).click();
const shot = async (p,id) => {
  const file=path.join(out,id+".png");
  // Full-viewport capture on a busy host can take longer than a single
  // interaction. Keep the stricter UI timeout for all navigation checks.
  await p.screenshot({path:file,timeout:30000});
  evidence.screenshots.push({id,sha256:hash(file)});
};
const checks = async (name,run) => {
  evidence.checking=name;
  console.log("checking",name);
  await run();
  evidence.checks.push(name);
  delete evidence.checking;
};
async function browser(options={}) {
  const browserType={chromium,firefox,webkit}[app];
  const executablePath=process.env.TAFFISH_TEST_BROWSER || (app==="chromium" && process.platform==="darwin"
    ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined);
  const b=await browserType.launch({headless:true, executablePath, ...options});
  evidence.browser=b.version();
  return b;
}
async function open(b, viewport={width:1440,height:900}, touch=false) {
  // Playwright WebKit's offline switch also blocks file:. Abort and audit every HTTP(S) route.
  const c=await b.newContext({viewport, hasTouch:touch, offline:app!=="webkit", colorScheme:"light",reducedMotion:"reduce"});
  await c.route(/^https?:/, route=>{evidence.remote.push(route.request().url());return route.abort();});
  const p=await c.newPage();
  p.setDefaultTimeout(6500);
  p.on("pageerror",err=>evidence.errors.push(String(err)));
  p.on("requestfailed",req=>evidence.requests.push([req.url().slice(0,140),req.failure()?.errorText]));
  p.on("console",msg=>{
    if(msg.type()==="warning" || msg.type()==="error") evidence.warnings.push(
      [msg.type(),msg.text().slice(0,300),evidence.checking,evidence.testing]);
  });
  await p.goto(pathToFileURL(input).href);
  await p.locator(action("start")).waitFor();
  evidence.environment=await p.evaluate(()=>({agent:navigator.userAgent,dpr:devicePixelRatio,
    viewport:[innerWidth,innerHeight],screen:[screen.width,screen.height],font:getComputedStyle(document.body).fontFamily}));
  return p;
}
async function run(task) {
  fs.mkdirSync(out);
  evidence.result="FAIL";
  try {
    await task();
    for(const name of ["errors","requests","remote"]) assert.deepEqual(evidence[name],[],name);
    assert.deepEqual(evidence.warnings.filter(([type])=>type==="error"),[],"unexpected browser console error");
    evidence.result="PASS";
    console.log("PASS", input, evidence.checks.length,"checks;",evidence.cells.length,"cells;",out);
  } catch(err) {
    evidence.failure=String(err.stack);
    console.error(evidence.checking,err,evidence.errors,evidence.warnings.slice(-3));
    process.exitCode=1;
  } finally {
    fs.writeFileSync(path.join(out,"receipt.json"),JSON.stringify(evidence,null,2)+"\n");
  }
}
module.exports={browser,evidence,run,open,checks,shot,action,look,click,out};
const deck=long?"complete":"brief", first=long?"cover":"means", pair=long?"page02":"compare";
const segment = id => '.trr-segments [data-page="'+id+'"]';
const landing = long?"score02":"spread";
async function navigation(p) {
  const see=id=>look(p,deck,id);
  const press=key=>p.keyboard.press(key);
  const visit=async id=>{await p.locator(segment(id)).click();await see(id);};
  await checks("start, reader inert; picker G/Esc, slide jump",async()=>{
    await click(p,"start");await see(first);
    assert(await p.locator(".report-shell").evaluate(e=>e.inert));
    await press("g");
    assert.equal(await p.locator(action("thumbnail")).count(),long?29:2);
    await shot(p,"picker");
    await press("Escape");await see(first);
    assert(await p.locator(".trr-picker").isHidden());
    await press("g");
    await p.locator(action("thumbnail")+'[data-page="'+pair+'"]').click();
    await see(pair);await shot(p,"pair");
  });
  await checks("reader inspection, exact resume, slide-specific exit",async()=>{
    await click(p,"inspect");
    const target=p.locator("#"+landing);
    await p.waitForFunction(id=>document.activeElement.id===id,landing);
    assert(Math.abs((await target.boundingBox()).y-24)<2);
    await p.locator(".trr-launch "+action("resume")).click();await see(pair);
    await press("Escape");
    await p.waitForFunction(id=>document.activeElement.id===id,landing);
    await click(p,"here");await see(pair);
    const original=await p.evaluate(()=>scrollY);
    await press("Escape");
    assert(Math.abs(await p.evaluate(()=>scrollY)-original)<2);
    assert(await p.locator(".trr-show").isHidden());
  });
  if (!long) await checks("component hidden in TOC; explicit entrance overrides first matching slide",async()=>{
    await p.locator(".trr-launch select").selectOption("review");
    await p.locator("#scores").evaluate(el=>el.scrollIntoView({behavior:"instant"}));
    await click(p,"here");await look(p,"review","means");
    await click(p,"close");
    await p.locator(".trr-launch select").selectOption(deck);
  });
  await checks("language, theme, chapter, pointer Space vs Tab Space",async()=>{
    await click(p,"start");await see(first);
    const languages=p.locator(".trr-show .trr-languages button"+action("language"));
    assert.equal(await languages.count(),2);
    await p.locator(action("language")+"[data-trr-lang=en]").click();await see(first);
    assert.equal(await languages.evaluateAll(buttons=>buttons.find(b=>b.getAttribute("aria-pressed")==="true")?.dataset.trrLang),"en");
    assert.equal(await p.locator("html").getAttribute("data-lang"),"en");
    const theme=p.locator(".trr-show .trr-tools select:not([data-trr-deck]):has(option[value=system])");
    await theme.selectOption("dark");
    assert.equal(await p.locator("html").getAttribute("data-theme"),"dark");
    await shot(p,"dark");
    await theme.selectOption("system");
    await p.emulateMedia({colorScheme:"light"});
    await p.waitForFunction(()=>document.documentElement.dataset.theme==="light");
    await p.locator(action("chapter")).first().click();await see(long?"page01":"means");
    await press("Space");await see(pair);
    await visit(long?"page01":"means");
    const beforeTab=await p.evaluate(()=>document.activeElement.outerHTML.slice(0,150));
    // macOS WebKit leaves focus on the dialog after a pointer click. Walk from the
    // actual starting point and require keyboard reachability in one traversal.
    const total=await p.locator(".trr-show :is(button,input,select):visible").count();
    for (let i=0;i<total;i++) {
      await press("Tab");
      if(await p.evaluate(()=>document.activeElement.closest(".trr-segments")!==null)) break;
    }
    const afterTab=await p.evaluate(()=>document.activeElement.outerHTML.slice(0,150));
    evidence.tab={beforeTab,afterTab};
    assert.equal(await p.evaluate(()=>document.activeElement.dataset.page),long?"page01":"means",JSON.stringify(evidence.tab));
    await press("ArrowRight");await see(long?"page01":"means");
    assert.equal(await p.evaluate(()=>document.activeElement.dataset.page),pair);
    await press("Space");await see(pair);
    await press("Home");await see(first);
    await press("PageDown");await see(long?"agenda":pair);
    await press("PageUp");await see(first);
    await press("ArrowRight");await see(long?"agenda":pair);
    await press("ArrowLeft");await see(first);
    await press("Space");await see(long?"agenda":pair);
    await press("Shift+Space");await see(first);
    await press("End");await see(long?"end":pair);
    await press("PageDown");
    await p.locator(".trr-show").waitFor({state:"hidden"});
  });
  await click(p,"start");await see(first);
  if(long) {
    if (extended) await checks("agenda, original table order, strips, crop, source, cross-slide case and overview",async()=>{
      const artwork=p.locator('.trr-page[data-kind="cover"] img');
      assert.equal(await artwork.getAttribute("alt"),"Illustration · Spread");
      await press("ArrowRight");await see("agenda");
      await p.locator(action("agenda")).first().click();await see("page01");
      await visit("page04");
      const table=p.locator(".trr-table");
      assert.deepEqual(await table.locator("tbody td").allTextContents(),["B","2","A","0"]);
      assert.deepEqual(await table.locator("th").allTextContents(),["Illustration · Group","Illustration · Value"]);
      await table.focus();await press("PageDown");await see("page04");
      await shot(p,"table");
      await visit("page05");
      assert.deepEqual(await p.locator(".trr-strip dd").allTextContents(),["B","2","A","0"]);
      await visit("page06");
      assert.equal(await p.locator(".trr-figure img").evaluate(img=>img.naturalWidth),250);
      assert.equal(await p.locator("#score06 img").evaluate(img=>img.naturalWidth),500);
      assert.equal(await p.locator(".trr-page .trr-legend").first().innerText(),"Illustration · Full figure in report");
      await shot(p,"crop");
      await visit("page07");await click(p,"case");await see("page11");
      await click(p,"back");await see("page07");
      await visit("page08");assert.equal(await p.locator(".trr-page").getAttribute("data-kind"),"chapter");
      await visit("page09");
      assert.deepEqual(await p.locator(".trr-page ul li").allTextContents(),["Illustration · First","Illustration · Second"]);
      await visit("page02");
      await p.locator(action("source")+'[data-component="window2_0"]').click();
      await p.waitForFunction(()=>document.activeElement.id==="window2_0");
      await p.locator(".trr-launch "+action("resume")).click();await see("page02");
    });
    await checks("A C B, same slide, back C A, previous by order",async()=>{
      await visit("page01");await visit("page03");await visit("page02");await visit("page02");
      await click(p,"back");await see("page03");
      await click(p,"back");await see("page01");
      await visit("page03");await click(p,"prev");await see("page02");
    });
    await checks("slow D interrupted before a first frame; stale commit must not enter history",async()=>{
      await visit("page01");
      const race=await p.evaluate(()=>{
        const el=document.querySelector(".trr-show");
        const fire=id=>document.querySelector('.trr-segments [data-page="'+id+'"]').click();
        fire("page14");
        const prior=[el.dataset.slide,el.dataset.loading];
        fire("page03");
        return [...prior,el.dataset.loading];
      });
      assert.deepEqual(race,["page01","page14","page03"]);
      await see("page03");
      await click(p,"back");await see("page01");
      assert.equal(await p.evaluate(()=>window.TrrStructure.activeCount()),0);
    });
    await checks("numeric input and Enter; next at end exits",async()=>{
      const input=p.locator(".trr-number input");
      await input.fill("4"); await press("ArrowLeft");await see("page01");
      await press("Enter");await see("page02");
      await press("End");await see("end");
      await click(p,"next");
      await p.locator(".trr-show").waitFor({state:"hidden"});
      await click(p,"start");await see(first);
    });
  }
  await checks("blank and image clicks never advance; one wheel, one page",async()=>{
    const id=long?"page01":"means";
    await visit(id);
    await p.locator(".trr-figure img").first().click();await see(id);
    await p.locator(".trr-page h2").click();await see(id);
    await p.mouse.wheel(0,120);await see(pair);
  });
  if(process.argv.includes("--fullscreen")) await checks("fullscreen request, browser event, escape ownership",async()=>{
    await click(p,"fullscreen");
    await p.waitForFunction(()=>document.fullscreenElement || !document.querySelector(".trr-notice").hidden);
    evidence.fullscreen=await p.evaluate(()=>({
      active:!!document.fullscreenElement, message:document.querySelector(".trr-notice").innerText,
      viewport:[innerWidth,innerHeight]
    }));
    await shot(p,"fullscreen");
    if(evidence.fullscreen.active) {
      await click(p,"fullscreen");
      await p.waitForFunction(()=>!document.fullscreenElement);
      await see(pair);
      await click(p,"fullscreen");
      await p.waitForFunction(()=>!!document.fullscreenElement);
      await press("Escape");
      await p.waitForFunction(()=>!document.fullscreenElement && document.querySelector(".trr-show").hidden);
      await click(p,"start");await see(first);
      await visit(pair);
    } else assert.match(evidence.fullscreen.message,/windowed|窗口/i);
    await see(pair);
    assert.equal(await p.locator(action("fullscreen")).getAttribute("aria-pressed"),"false");
  });
  await checks("native print media hides show, never hides report",async()=>{
    await p.emulateMedia({media:"print"});
    assert(await p.locator(".trr-show").isHidden());
    assert(await p.locator("#"+landing).isVisible());
    await p.emulateMedia({media:"screen"});
    await see(pair);
  });
  await checks("change decks, history isolation",async()=>{
    await p.locator(".trr-show [data-trr-deck]").selectOption("review");
    await look(p,"review",long?"page16":"compare");
    assert(await p.locator(action("back")).isDisabled());
    await click(p,"close");
    await p.locator(".trr-launch select").selectOption(deck);
  });
}

async function annotate(p) {
  const press=k=>p.keyboard.press(k);
  const paths=p.locator(".trr-ink path");
  const change=(key,id)=>press(key).then(()=>look(p,deck,id));
  const single=long?"page01":"means";
  await p.locator(".trr-launch select").selectOption(deck);
  await click(p,"start");await look(p,deck,first);
  await p.locator(segment(single)).click();await look(p,deck,single);
  await checks("laser, pointer continuity, freehand, rectangle, line, taper arrow",async()=>{
    await press("q");await p.mouse.move(500,400);
    const spot=p.locator(".trr-spot");
    const before=await spot.boundingBox();
    assert(before);
    await change("ArrowRight",pair);assert.deepEqual(await spot.boundingBox(),before);
    await press("w");assert(await spot.isHidden());
    for(let i=0;i<4;i++) {
      const y=320+i*70;
      await p.locator(action("shape")).nth(i).click();
      await p.mouse.move(270,y);await p.mouse.down();
      await p.mouse.move(520,y+55,{steps:5});await p.mouse.up();
      assert.equal(await paths.count(),i+1);
      const distance=await paths.nth(i).evaluate((el,y)=>{
        const matrix=el.getScreenCTM(), length=el.getTotalLength();
        let min=Infinity;
        for(let s=0;s<=length;s+=.5) {
          const point=el.getPointAtLength(s).matrixTransform(matrix);
          min=Math.min(min,Math.hypot(point.x-520,point.y-y-55));
        }
        return min;
      },y);
      assert(distance<1,"pointer to path endpoint: "+distance);
    }
    await shot(p,"ink");
    await press("w");await press("z");assert.equal(await paths.count(),3);
    await press("x");assert.equal(await paths.count(),0);
  });
  await checks("interrupted strokes: buttons=0 / cancel / capture lost / blur; repeated finish is idempotent",async()=>{
    await press("w");
    for (const type of ["pointermove","pointercancel","lostpointercapture","blur"]) {
      await p.mouse.move(450,380);await p.mouse.down();await p.mouse.move(510,440,{steps:3});
      await p.evaluate(type=>{
        const stage=document.querySelector(".trr-stage");
        if(type==="blur") window.dispatchEvent(new Event("blur"));
        else stage.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:1,buttons:0,clientX:512,clientY:442}));
      },type);
      await p.mouse.up();
      assert.equal(await paths.count(),1);
      await press("z");assert.equal(await paths.count(),0);
    }
    await p.mouse.click(410,400);assert.equal(await paths.count(),0);
    await p.mouse.move(410,400);await p.mouse.down();await p.mouse.move(510,480);await p.mouse.up();
    await press("w");
  });
  await checks("anchored Alt+wheel, minimap, reset on next, page & session ink isolation",async()=>{
    await p.mouse.move(510,480);
    const before=await paths.first().boundingBox();
    await p.keyboard.down("Alt");await p.mouse.wheel(0,-120);await p.keyboard.up("Alt");
    await p.locator(".trr-map").waitFor();
    const after=await paths.first().boundingBox();
    assert(Math.abs((before.x-510)*1.25-(after.x-510))<2);
    assert(Math.abs((before.y-480)*1.25-(after.y-480))<2);
    await shot(p,"zoom");
    await p.locator(".trr-map").click({position:{x:10,y:10}});
    assert.equal(await p.locator(".trr-stage").evaluate(el=>el.scrollLeft),0);
    await change("ArrowLeft",single);assert(await p.locator(".trr-map").isHidden());
    assert.equal(await paths.count(),0);
    await change("ArrowRight",pair);assert.equal(await paths.count(),1);
    await click(p,"close");
    await click(p,"start");await look(p,deck,first);
    await p.locator(segment(pair)).click();await look(p,deck,pair);assert.equal(await paths.count(),0);
    await click(p,"close");
  });
}
const plans=long?{
  complete:["cover","agenda",...Array.from({length:26},(_,i)=>"page"+String(i+1).padStart(2,"0")),"end"],
  review:["page16","page14","page01"]
}:{brief:["means","compare"],review:["compare","means"]};
async function matrix(b) {
  const sizes=[[1440,900],[390,844]];
  if(process.argv.includes("--extras")) sizes.push([1600,1000],[1280,900],[981,900],[980,900],[979,900],[640,450],[320,568]);
  const expectedCells=sizes.length*2*2*Object.values(plans).reduce((n,d)=>n+d.length,0);
  evidence.expectedCells=expectedCells;
  for(const [width,height] of sizes) {
    const touch=width<700;
    const p=await open(b,{width,height},touch);
    try {
      for(const lang of ["zh","en"]) for(const theme of ["light","dark"]) for(const [key,ids] of Object.entries(plans)) {
        const desc=[width,height,lang,theme,key].join("-");
        await checks(desc,async()=>{
          await p.locator('[data-lang-toggle="'+lang+'"]').click();
          await p.locator('[data-trr-mode="'+theme+'"]').click();
          await p.locator(".trr-launch select").selectOption(key);
          await click(p,"start");
          for(const [i,id] of ids.entries()) {
            evidence.testing=id;
            await look(p,key,id);
            const record=await p.evaluate(()=>{
              const $=s=>document.querySelector(s), el=$(".trr-page"), show=$(".trr-show"),root=document.documentElement;
              const bounds=el.querySelector("h2").getBoundingClientRect();
              const nav=$(".trr-nav").getBoundingClientRect();
              return {
                lang:root.dataset.lang,theme:root.dataset.theme,deck:show.dataset.deck,id:show.dataset.slide,
                title:el.querySelector("h2").innerText,
                n:Number($(".trr-number input").value), models:el.querySelectorAll(".trr-model").length,
                images:Array.from(el.querySelectorAll(".trr-figure img"),img=>({w:img.naturalWidth,id:img.parentElement.dataset.component})),
                xOverflow:Math.max(show.scrollWidth-show.clientWidth,$(".trr-stage").scrollWidth-$(".trr-stage").clientWidth,
                  ...[".trr-bar",".trr-footer"].map(s=>$(s).scrollWidth-$(s).clientWidth)),
                reachable:bounds.y>=0 && bounds.bottom<innerHeight && nav.bottom<=innerHeight+1,
                smallTargets:Array.from(show.querySelectorAll("button,select")).filter(btn=>{
                  const r=btn.getBoundingClientRect();return r.width && (r.width<23.99 || r.height<23.99);
                }).map(btn=>btn.outerHTML.slice(0,100)),
                hash:location.hash,focus:document.activeElement.dataset.trrAction || document.activeElement.tagName
              };
            });
            evidence.cells.push({width,height,...record});
            assert.equal(record.lang,lang);assert.equal(record.theme,theme);
            assert.equal(record.id,id);assert.equal(record.deck,key);assert.equal(record.n,i+1);
            assert(record.title && record.reachable && record.xOverflow<=1,JSON.stringify(record));
            assert.deepEqual(record.smallTargets,[]);
            if (long) assert(record.title.startsWith(lang==="zh"?"示例":"Illustration"));
            if(["page14","page16"].includes(id)) assert.equal(record.models,3);
            else if(extended && ["page08","page09"].includes(id)) assert.equal(record.images.length,0);
            else if(!["cover","agenda","end"].includes(id)) {
              assert.equal(record.images.length,id===pair?2:1);
              assert(record.images.every(v=>v.w>0));
            }
            if(extended && id==="page10" && (width<=840 || height<=600)) assert.match(await p.locator(".trr-summary").innerText(),/Short/);
            if(extended && id==="page16") assert.match(await p.locator(".trr-metrics").last().innerText(),lang==="zh"?/缺测/:/Missing/);
            if(id===pair || id==="page14") await shot(p,desc+"-"+id);
            if (touch) await p.locator(action("next")).tap();
            else await click(p,"next");
          }
          await p.locator(".trr-show").waitFor({state:"hidden"});
          delete evidence.testing;
        });
      }
    } catch(err) {await shot(p,"matrix-failure");throw err;}
    finally {await p.context().close();}
  }
  assert.equal(evidence.cells.length,expectedCells);
  assert.equal(new Set(evidence.cells.map(c=>[c.width,c.height,c.lang,c.theme,c.deck,c.id].join("/"))).size,expectedCells);
}
if(require.main===module) run(async()=>{
  const b=await browser();
  try {
    const p=await open(b);
    try {await navigation(p);await annotate(p);}
    catch (err) {await shot(p,"failure");throw err;}
    await p.context().close();
    if (suite) await matrix(b);
  } finally {await b.close();}
});
