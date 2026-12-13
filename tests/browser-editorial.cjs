// node tests/browser-editorial.cjs DELIVERY NEW-EVIDENCE
// Compare native output with a fixed desktop grid. Smaller viewports must reflow.
const fs=require("node:fs"), path=require("node:path"), assert=require("node:assert/strict");
const {pathToFileURL}=require("node:url");
const engine=process.env.TAFFISH_TEST_ENGINE||"chromium";
const driverType=require("playwright")[engine];
const hash=f=>require("node:crypto").createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const [,driver,input,out]=process.argv;
fs.mkdirSync(out);
const results={engine,driver:hash(driver),matrix:[],errors:[],network:[]};
const action=k=>'[data-trr-action="'+k+'"]';
const turn=p=>p.evaluate(()=>document.fonts.ready.then(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)))));
const desktop={
  read:{".report-sidebar":[18,18,292,864],".language-switch":[37,117,163,38],".hero":[329,37,1074,295],
        ".hero h1":[354,89,1024,39],".hero .lead":[354,144,1024,102],".meta-grid":[354,265,1024,42],
        ".trr-roadmap":[311,350,1110,462]},
  // Keep the EPA content reference. The two former cover-only offsets
  // intentionally follow the shared controls on every slide instead.
  opening:{".trr-bar":[39,25,1362,38],".trr-page h2":[127,393,575,70],".trr-body":[738,238,575,425],
           ".trr-nav":[945,850,456,42]},
  contents:{".trr-body":[69,171,1302,655],".trr-agenda-list":[232,280,976,437]},
  background:{".trr-body":[39,176,1362,650]},
  walk1:{".trr-bar":[39,25,1362,38],".trr-chapters":[39,74,1362,43],".trr-page":[39,128,1362,698],
         ".trr-body":[39,219,1362,607],".trr-footer":[0,841,1440,59]},
  picker:{".trr-picker":[0,0,230,841],".trr-body":[269,219,1132,607]},
  closing:{".trr-page h2":[613,474,213,62],".trr-body":[655,364,130,86]}
};
async function test(b,edition,w,h,lang){
  const f=path.join(input,edition,"report.html"),size=w+"x"+h,key=edition+"-"+lang+"-"+size;
  const rec={key,html:hash(f),visits:0,grid:[],slides:[]};results.matrix.push(rec);
  const p=await b.newPage({viewport:{width:w,height:h},offline:engine!=="webkit",reducedMotion:"reduce",locale:"zh-CN"});
  p.setDefaultTimeout(18000);
  p.on("pageerror",e=>results.errors.push(key+": "+e.message));
  await p.route(/^https?:/,r=>{results.network.push(r.request().url());return r.abort()});
  const $=q=>p.locator(q), btn=a=>$(action(a));
  async function snap(n){
    await turn(p);
    if(engine==="chromium" && w===1440 && lang==="zh"){
      for(const [q,expected] of Object.entries(desktop[n]||{})){
        const pos=await $(q).first().boundingBox();
        const actual=["x","y","width","height"].map(k=>Math.round(pos[k]));
        const delta=Math.max(...actual.map((x,i)=>Math.abs(x-expected[i])));
        rec.grid.push({n,q,expected,actual,delta});
        if(delta>2) results.errors.push(key+" "+n+" "+q+" grid "+delta);
      }
    }
    if(edition==="main" && (w===1440 || w===390) && (lang==="zh" || ["contents","walk1","dark"].includes(n)))
      await p.screenshot({path:path.join(out,key+"-"+n+".png"),animations:"disabled",timeout:30000});
  }
  try{
    await p.goto(pathToFileURL(path.resolve(f)).href);
    if(lang==="en")await $('[data-lang-toggle="en"]').click();
    await turn(p);
    assert.equal(await $(".trr-roadmap a").count(),8);
    assert.equal(await $(".section-nav a[href='#chart1']").count(),0);
    assert.equal(await $("#chart1").count(),1);
    assert.equal(await $("#record_link").count(),edition==="main"?0:1);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await snap("read");
    const ids=await p.evaluate(()=>JSON.parse(document.querySelector("#trr-presentation-data").textContent).slides.map(s=>s.id));
    assert.equal(ids.length,29);
    const look=async id=>{await $('.trr-show[data-slide="'+id+'"]:not([data-loading]):not([hidden])').waitFor();await turn(p)};
    if(w===1440 && lang==="zh"){
      await $(".trr-roadmap a").first().click();
      await p.waitForFunction(()=>Math.abs(document.querySelector("#routes").getBoundingClientRect().top-24)<3);
      assert.equal(await $("#routes .structured-note-item").count(),4);
      await snap("chapter");
      await p.evaluate(()=>window.scrollTo({top:0,behavior:"instant"}));
    }
    await btn("start").click();
    for(const id of ids){
      if(id!==ids[0]) await btn("next").click();
      await look(id);
      if(id===ids[0]){
        rec.viewport=await p.evaluate(()=>[innerWidth,innerHeight]);
        rec.fullscreen=await p.evaluate(()=>!!document.fullscreenElement);
        assert.deepEqual(rec.viewport,[w,h]);
      }
      const view=await p.evaluate(()=>{
        const sheet=document.querySelector(".trr-show .trr-page"),show=document.querySelector(".trr-show");
        const box=sheet.querySelector(".trr-body").getBoundingClientRect();
        const bounds=selector=>{
          const el=show.querySelector(selector);
          const {x,y,width,height}=el.getBoundingClientRect();
          return [x,y,width,height];
        };
        const controls=[".trr-header",".trr-bar",".trr-title",".trr-title > span",".trr-signature",
          ".trr-footer",".trr-zoom-bar",".trr-zoom-value",".trr-zoom-range",".trr-nav",".trr-number input",
          ".trr-languages",
          ...["options","theme-light","theme-dark","laser","pen","close","inspect",
            "zoom-in","zoom-out","zoom","back","prev","picker","next"].map(k=>"[data-trr-action="+k+"]")];
        const frame=Object.fromEntries(controls.map(q=>[q,bounds(q)]));
        const rail=bounds(".trr-rail");
        return {id:show.dataset.slide,frame,rail,bg:getComputedStyle(show).backgroundColor,
          inspectDisabled:show.querySelector("[data-trr-action=inspect]").disabled,
          width:box.width,height:box.height,overflow:Math.max(show.scrollWidth-show.clientWidth,sheet.scrollWidth-sheet.clientWidth),
          images:[...sheet.querySelectorAll("img")].map(i=>[i.naturalWidth,i.getBoundingClientRect().width,i.getBoundingClientRect().height]),
          chapters:show.querySelectorAll(".trr-chapter").length};
      });
      rec.visits++;rec.slides.push(view);
      const first=rec.slides[0];
      assert.equal(view.bg,first.bg,id+" backdrop");
      for(const [q,rect] of Object.entries(view.frame)){
        assert(rect[2]>0 && rect[3]>0,id+" missing "+q);
        assert(rect.every((v,i)=>Math.abs(v-first.frame[q][i])<=.5),id+" moved "+q+" "+rect+" vs "+first.frame[q]);
      }
      if(view.rail[2]){
        rec.rail??=view.rail;
        assert(view.rail.every((v,i)=>Math.abs(v-rec.rail[i])<=.5),id+" moved progress "+view.rail+" vs "+rec.rail);
      }
      if(["opening","contents","background","walk1"].includes(id))
        assert.equal(view.inspectDisabled,["opening","contents"].includes(id),id+" evidence link");
      if(view.overflow>1||view.width<30||view.height<30||view.images.flat().some(x=>x<2))results.errors.push(key+" "+JSON.stringify(view));
      assert.equal(view.chapters,8);
      if(["walk6","length"].includes(id) && w>=1280){
        const coords=await $(".trr-strip dd").evaluateAll(items=>items.map(x=>Math.round(x.getBoundingClientRect().y)));
        assert.equal(coords.length,3);assert.equal(new Set(coords).size,1);
      }
      if(id==="grove" && w>=1280) assert(await $(".trr-table td").first().evaluate(e=>parseFloat(getComputedStyle(e).fontSize)>=16));
      if(id==="contents")assert.equal(await btn("agenda").count(),8);
      if(id==="grove"){
        await btn("theme-dark").click();
        await $("html[data-theme=dark]").waitFor();
        rec.headerContrast=await $(".trr-table th").first().evaluate(el=>{
          const luma=rgb=>rgb.match(/\d+/g).slice(0,3).reduce((sum,n,i)=>{
            const v=n/255;
            return sum+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
          },0);
          const s=getComputedStyle(el),fg=luma(s.color),bg=luma(s.backgroundColor);
          return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05);
        });
        assert(rec.headerContrast>=4.5, "low contrast in dark table header");
        await snap("dark-table");
        await btn("theme-light").click();
      }
      if(id==="background")assert(!await $(".trr-chapters").isVisible());
      if(id==="walk1"&&w===1440)assert(await $(".trr-chapters").isVisible());
      if(["opening","contents","background","walk1","grove","walk6","baseline","review_c","closing"].includes(id))await snap(id);
      if(id==="walk1"){
        await btn("picker").click();await $(".trr-picker").waitFor();
        assert.equal(await btn("thumbnail").count(),29);await snap("picker");
        await p.keyboard.press("Escape");await $(".trr-picker").waitFor({state:"hidden"});
      }
    }
    await p.keyboard.press("Home");await look("opening");
    await p.keyboard.press("ArrowRight");await look("contents");
    await btn("agenda").nth(7).click();await look("walk8");
    await btn("next").click();await look("review_c");
    await btn("case").click();await look("low");
    await btn("back").click();await look("review_c");
    await btn("theme-dark").click();await $("html[data-theme=dark]").waitFor();await snap("dark");
    await btn("theme-light").click();
    const other=lang==="zh"?"en":"zh";
    const languages=$(".trr-show .trr-languages button"+action("language"));
    const current=()=>languages.evaluateAll(buttons=>buttons.filter(b=>b.getAttribute("aria-pressed")==="true").map(b=>b.dataset.trrLang));
    const toolbar=()=>$(".trr-bar,.trr-footer,.trr-show .trr-languages button,.trr-show .trr-zoom-bar,.trr-show .trr-nav").evaluateAll(els=>
      els.flatMap(el=>{const {x,y,width,height}=el.getBoundingClientRect();return [x,y,width,height]}));
    const before=await toolbar();
    assert.equal(await languages.count(),2);
    assert.deepEqual(await current(),[lang]);
    await $(action("language")+"[data-trr-lang="+other+"]").click();
    await $("html[data-lang="+other+"]").waitFor();
    await look("review_c");
    assert.deepEqual(await current(),[other]);
    const after=await toolbar();
    assert.equal(after.length,before.length);
    rec.languageDelta=Math.max(...before.map((n,i)=>Math.abs(n-after[i])));
    assert(rec.languageDelta<=.5,"language controls shifted "+rec.languageDelta+" px");
    await btn("inspect").click();
    await $(".trr-show").waitFor({state:"hidden"});
    await p.waitForFunction(()=>{const r=document.querySelector("#chart8").getBoundingClientRect();return r.top<innerHeight&&r.bottom>0});
    await $(".trr-reader-shelf "+action("resume")).click();await look("review_c");
    await p.keyboard.press("Escape");await $(".trr-show").waitFor({state:"hidden"});
    await p.waitForFunction(()=>!document.fullscreenElement && !document.querySelector(".report-shell").inert);
    await p.emulateMedia({media:"print"});
    assert.equal(await $(".report-main .plot-card:visible").count(),9);
    assert.equal(await $(".trr-reader-shelf:visible").count(),0);
    rec.journey=true;
  }catch(e){results.errors.push(key+": "+String(e).slice(0,460));await p.screenshot({path:path.join(out,key+"-issue.png"),timeout:30000}).catch(()=>{})}
  finally{await p.close()}
}
(async()=>{
  // Gecko enters the headless screen's fixed size. Exercise real fullscreen
  // separately; keep every layout cell at the actual specified viewport.
  const b=await driverType.launch(engine==="firefox"?{firefoxUserPrefs:{"full-screen-api.enabled":false}}:
    {executablePath:engine==="chromium"?process.env.CHROME_BIN:undefined});
  results.browser=b.version();
  try{
    for(const [w,h] of [[1440,900],[390,844],[1280,720],[667,375],[320,568]]){
      for(const edition of ["main","full"]){
        if(engine==="firefox") for(const lang of ["zh","en"]) await test(b,edition,w,h,lang);
        else await Promise.all(["zh","en"].map(lang=>test(b,edition,w,h,lang)));
      }
    }
  }finally{
    await b.close();fs.writeFileSync(path.join(out,"result.json"),JSON.stringify(results,null,2));
  }
  console.log(JSON.stringify({cases:results.matrix.length,visits:results.matrix.reduce((s,r)=>s+r.visits,0),errors:results.errors,network:results.network}));
  assert.deepEqual(results.network,[]);assert.deepEqual(results.errors,[]);
})().catch(e=>{console.error(e);process.exitCode=1});
