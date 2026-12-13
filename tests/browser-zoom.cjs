// node tests/browser-zoom.cjs REPORT.html NEW_DIRECTORY (editorial or classic starter)
// The same installation-free, offline test runs on Chromium, WebKit and Firefox.
const assert=require("node:assert/strict");
const {browser,run,open,checks,action,click,shot,evidence}=require("./browser-presentation.cjs");

const key=(p,k)=>p.keyboard.press(k);
const settle=p=>p.locator(".trr-show[data-slide]:not([hidden]):not([data-loading])").waitFor();
const ticket=p=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const editor=p=>p.locator(".trr-zoom-value");
const rail=p=>p.locator(".trr-zoom-range");
async function expectZoom(p,percent) {
  await p.waitForFunction(value=>{
    const $=q=>document.querySelector(q);
    return $(".trr-zoom-range").value===String(value) && $(".trr-zoom-value").value===value+"%" &&
      $(".trr-zoom-range").getAttribute("aria-valuetext")===value+"%" &&
      Math.abs(new DOMMatrix(getComputedStyle($(".trr-page")).transform).a-value/100)<.0001 &&
      $(".trr-map").hidden===(value===100) && $("[data-trr-action=zoom-in]").disabled===(value===500) &&
      $("[data-trr-action=zoom-out]").disabled===(value===100);
  },percent);
}
async function type(p,value) {
  await editor(p).fill(value);
  await key(p,"Enter");
}
async function checkFrame(p,lang) {
  await ticket(p);
  const record=await p.evaluate(()=>{
    const $=q=>document.querySelector(q), bar=$(".trr-zoom-bar"), page=$(".trr-stage").getBoundingClientRect();
    return {
      width:innerWidth,height:innerHeight,lang:document.documentElement.dataset.lang,
      slide:$(".trr-show").dataset.slide,stageHeight:page.height,
      overflow:Math.max(...[".trr-show",".trr-bar",".trr-footer",".trr-zoom-bar"].map(s=>$(s).scrollWidth-$(s).clientWidth)),
      controls:[...bar.querySelectorAll("input,button")].map(el=>{
        const {x,y,width,height}=el.getBoundingClientRect();
        return {name:el.getAttribute("aria-label"),x,y,width,height,hit:el.contains(document.elementFromPoint(x+width/2,y+height/2))};
      })
    };
  });
  evidence.cells.push(record);
  assert.deepEqual({width:record.width,height:record.height},p.viewportSize(),"actual presentation viewport");
  assert.equal(record.lang,lang);
  assert(record.overflow<=1 && record.stageHeight>40,JSON.stringify(record));
  assert.equal(record.controls.length,5);
  for(const c of record.controls) assert(c.name && c.width>=24 && c.height>=24 && c.x>=-1 && c.y>=-1 &&
    c.x+c.width<=record.width+1 && c.y+c.height<=record.height+1 && c.hit,JSON.stringify(record));
}
async function start(p,lang) {
  if(lang==="en")await p.locator('[data-lang-toggle=en]').click();
  await click(p,"start");await settle(p);
  if(await p.locator(".trr-show[data-slide=opening]").isVisible()){
    await click(p,"next");await p.locator(".trr-show[data-slide=contents]").waitFor();
    await p.locator(action("agenda")).first().click();
    await p.locator(".trr-show[data-slide=walk1]").waitFor();
  }
  if(await p.locator(action("tools")).isVisible())await click(p,"tools");
  await checkFrame(p,lang);
  await expectZoom(p,100);
}
async function interaction(p) {
  const slide=()=>p.locator(".trr-show").getAttribute("data-slide");
  const initial=await slide();
  await checks("numeric entry, rejected values and Esc restore",async()=>{
    await type(p,"137%");await expectZoom(p,137);
    for(const value of ["99","501","-150","10x","200.5",""]){
      await type(p,value);
      assert.equal(await rail(p).inputValue(),"137");
      assert(await editor(p).evaluate(e=>document.activeElement===e));
    }
    await editor(p).fill("250");await key(p,"Escape");
    await expectZoom(p,137);assert.equal(await slide(),initial);
    assert(await p.locator(".trr-show").isVisible());
    await editor(p).fill("412");await key(p,"Tab");await expectZoom(p,137);
    for(const field of [editor(p),p.locator(".trr-number input")]) {
      await field.focus();await key(p,"Tab");
      assert.equal(await p.evaluate(()=>String(getSelection())),"","stale selection after Tab");
      assert(await p.locator(".trr-show").isVisible());
      assert.equal(await slide(),initial);
    }
    await editor(p).focus();
    await p.locator(".trr-segments [aria-current]").click();
    await settle(p);
    assert.equal(await p.evaluate(()=>String(getSelection())),"","stale percent selection");
    assert(await editor(p).evaluate(el=>el.selectionStart===el.selectionEnd));
    await expectZoom(p,137);
    await editor(p).fill("200");await key(p,"ArrowRight");await key(p,"w");await key(p,"0");
    assert.equal(await p.locator(".trr-show").getAttribute("data-tool"),"");
    assert.equal(await slide(),initial);
    await type(p,"250");await expectZoom(p,250);
    await shot(p,"manual-250");
  });
  await checks("slider: exact keyboard increments, limits and pointer drag",async()=>{
    await rail(p).focus();await key(p,"ArrowRight");await expectZoom(p,251);
    await key(p,"ArrowLeft");await expectZoom(p,250);
    await key(p,"End");await expectZoom(p,500);
    await key(p,"Home");await expectZoom(p,100);
    const r=await rail(p).boundingBox(), y=r.y+r.height/2;
    await p.mouse.move(r.x+8,y);await p.mouse.down();
    await p.mouse.move(r.x+r.width*.78,y,{steps:12});await p.mouse.up();
    const n=Number(await rail(p).inputValue());
    assert(n>300 && n<500,String(n));
    await expectZoom(p,n);assert.equal(await slide(),initial);
    await click(p,"zoom");await expectZoom(p,100);
    // Separate these fresh Escape presses from the earlier browser-managed
    // native fullscreen exit (which may emit a delayed fullscreenchange).
    for(const field of [editor(p),p.locator(".trr-number input")]) {
      await field.focus();await key(p,"Escape");
      await p.waitForFunction(()=>document.activeElement.matches(".trr-show"));
      assert.equal(await p.evaluate(()=>String(getSelection())),"","stale selection after Escape");
      assert(await p.locator(".trr-show").isVisible());
      assert.equal(await slide(),initial);
    }
  });
  await checks("buttons, shortcuts and anchored zoom-out after panning",async()=>{
    await click(p,"zoom-in");await expectZoom(p,125);
    await click(p,"zoom-out");await expectZoom(p,100);
    await type(p,"500");await expectZoom(p,500);
    await key(p,"-");await expectZoom(p,400);
    await key(p,"=");await expectZoom(p,500);
    const camera=()=>p.locator(".trr-stage").evaluate(stage=>{
      const b=stage.getBoundingClientRect(), page=stage.querySelector(".trr-page").getBoundingClientRect();
      return [(b.x+b.width/2-page.x)/page.width,(b.y+b.height/2-page.y)/page.height];
    });
    // Near both limits, but not on them: after zooming out a point at
    // the absolute edge cannot stay centered without exposing blank margins.
    await p.locator(".trr-stage").evaluate(e=>e.scrollTo(.99*(e.scrollWidth-e.clientWidth),.99*(e.scrollHeight-e.clientHeight)));
    const before=await camera();
    await type(p,"490");await expectZoom(p,490);
    const after=await camera();
    assert(before.every((v,i)=>Math.abs(after[i]-v)<.002),JSON.stringify({before,after}));
    await key(p,"0");await expectZoom(p,100);
    const b=await p.locator(".trr-stage").boundingBox();
    await p.mouse.move(b.x+b.width*.33,b.y+b.height*.36);
    await p.keyboard.down("Alt");await p.mouse.wheel(0,-110);await p.keyboard.up("Alt");
    await expectZoom(p,125);
    await p.locator(".trr-map").click({position:{x:12,y:12}});
    assert.equal(await p.locator(".trr-stage").evaluate(el=>el.scrollLeft),0);
    await click(p,"next");await p.waitForFunction(id=>document.querySelector(".trr-show").dataset.slide!==id,initial);
    await expectZoom(p,100);
  });
}
run(async()=>{
  // Firefox's headless native fullscreen forces every viewport to 1366×768.
  // Exercise its real responsive windowed fallback for this sizing matrix.
  const b=await browser(evidence.engine==="firefox" ? {firefoxUserPrefs:{"full-screen-api.enabled":false}} : {});
  try {
    for(const [width,height] of [[1440,900],[960,720],[667,375],[390,844],[320,568]]) {
      for(const lang of ["zh","en"]) {
        const touch=width<700, p=await open(b,{width,height},touch);
        const desc=width+"-"+height+"-"+lang;
        try {
          await checks("toolbar "+desc,async()=>{
            await start(p,lang);
            if(width===320 || width===1440) await shot(p,desc);
            if(touch) {
              await rail(p).tap();
              const n=Number(await rail(p).inputValue());
              assert(n>100 && n<500);
              await expectZoom(p,n);
              await p.locator(action("zoom")).tap();await expectZoom(p,100);
            }
          });
          if(width===1440 && lang==="zh")await interaction(p);
        } catch(err) {await shot(p,desc+"-failure");throw err;}
        finally {await p.context().close();}
      }
    }
  } finally {await b.close();}
});
