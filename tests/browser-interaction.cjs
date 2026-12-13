// node tests/browser-interaction.cjs EDITORIAL_REPORT.html NEW_DIRECTORY
// Real Chromium fullscreen, plus isolated unsupported/denied/late-entry cases.
const {strict:assert}=require("node:assert");
const {browser,run,open,checks,shot,action,click,evidence}=require("./browser-presentation.cjs");
const settle=(p,id)=>p.locator('.trr-show[data-slide="'+id+'"]:not([hidden]):not([data-loading])').waitFor();
async function screen(p,on) {
  await p.waitForFunction(on=>{
    const el=document.querySelector(".trr-show");
    // Closing removes the controls from use. Re-entry rebuilds them; check
    // the visible toggle and the actual native state independently.
    return (on?document.fullscreenElement===el && !el.hidden:!document.fullscreenElement) &&
      (el.hidden || el.querySelector("[data-trr-action=fullscreen]").getAttribute("aria-pressed")===String(on));
  },on);
}
async function pointer(p,name,id,index=0,touch=false) {
  await p.keyboard.press("Tab");
  const link=p.locator(action(name)).nth(index);
  if(touch) await link.tap();
  else await link.click();
  await p.mouse.move(1,1);
  await settle(p,id);
  assert(await p.evaluate(()=>{
    const show=document.querySelector(".trr-show");
    return show.contains(document.activeElement) && !String(getSelection()) &&
      !show.querySelector("button:focus-visible,a:focus-visible,input:focus-visible");
  }),name+" after Tab");
}
async function rail(p) {
  const key=k=>p.keyboard.press(k);
  const track=p.locator(".trr-chapters");
  assert.equal(await track.locator("button").evaluateAll(list=>list.filter(b=>b.tabIndex>=0).length),1);
  await key("Tab");
  assert(!await track.locator(":focus").count(),"click then Tab must not activate the next segment");
  for(let i=0;i<20 && !await track.locator(":focus").count();i++) await key("Tab");
  const here=()=>track.locator("button:focus-visible").getAttribute("data-page");
  assert.equal(await here(),"walk1");
  await key("End");
  assert.equal(await here(),await track.locator("[data-page]").last().getAttribute("data-page"));
  await key("Home");await key("ArrowRight");
  const next=await here();
  assert.notEqual(next,"walk1");
  await settle(p,"walk1");
  assert.equal(await track.locator("[aria-current]").getAttribute("data-page"),"walk1");
  await shot(p,"rail-preview-"+p.viewportSize().width);
  await key("Tab");assert(!await track.locator(":focus").count());
  await key("Shift+Tab");assert.equal(await here(),"walk1");
  await key("ArrowRight");await key("Enter");await settle(p,next);
  await p.locator(action("segment")).first().click();await settle(p,"walk1");
}
async function draw(p,touch) {
  const key=k=>p.keyboard.press(k);
  const shape=async n=>assert.equal(await p.locator('[data-shape][aria-pressed=true]').getAttribute("data-shape"),String(n));
  const paths=p.locator(".trr-ink path");
  const rect=()=>p.locator(".trr-ink").boundingBox();
  const original=await rect();
  await key("w");await shape(0);
  assert.deepEqual(await rect(),original,"pen toolbar moved the canvas");
  const [title,palette,trigger]=await Promise.all([".trr-title",".trr-drawbar",action("pen")].map(s=>p.locator(s).boundingBox()));
  assert(title.width>0 && (title.y+title.height<=palette.y+1 || title.x+title.width<=palette.x));
  assert(palette.x>=trigger.x+trigger.width-1 && Math.abs(trigger.y-palette.y)<6);
  assert(await p.locator(".trr-cycle").isVisible());
  assert.equal(await p.locator(".trr-drawbar").getAttribute("aria-keyshortcuts"),"Tab Shift+Tab");
  for(const [k,order] of [["Tab",[1,2,3,0]],["Shift+Tab",[3,2,1,0]]]) {
    for(const n of order) {await key(k);await shape(n)}
  }
  await p.keyboard.down("Tab");await p.keyboard.down("Tab");await p.keyboard.up("Tab");await shape(1);
  await p.locator("[data-shape='2']").click();await key("Shift+Tab");
  await shape(1);
  assert.equal(await p.evaluate(()=>document.activeElement.dataset.shape),"1");
  await key("g");await key("Tab");await shape(1);await key("Escape");
  await click(p,"options");await key("Tab");await shape(1);await key("Escape");
  await p.locator(".trr-number input").click();await key("Tab");await shape(1);
  await key("Shift+Tab");await shape(0);
  const bar=await p.locator(".trr-drawbar").boundingBox();
  assert(bar.x>=0 && bar.x+bar.width<=p.viewportSize().width+1);
  assert(await p.locator(".trr-drawbar button").evaluateAll(items=>items.length===7 && items.every(b=>{
    const r=b.getBoundingClientRect();
    return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)) &&
      [...b.querySelectorAll("span,svg")].some(el=>el.getBoundingClientRect().width>0);
  })),"each pen control must show a label or icon and accept a pointer");
  await p.mouse.click(bar.x+12,bar.y+12);
  await shot(p,touch?"compact-pen":"desktop-pen");
  const r=await p.locator(".trr-ink").boundingBox(), x=r.x+16,y=r.y+20;
  assert(r.width>130 && r.height>120);
  await p.mouse.click(x,y);assert.equal(await paths.count(),1);
  for(let n=0;n<4;n++) {
    if(n) await key("Tab");
    await shape(n);
    await p.mouse.move(x,y);await p.mouse.down();
    await p.mouse.move(x+90,y+16,{steps:4});await key("Tab");await shape(n);
    if(n) await p.keyboard.down("Shift");
    await p.mouse.up();
    if(n) await p.keyboard.up("Shift");
    assert.equal(await paths.count(),n+2);
    const dims=await paths.last().evaluate(el=>{
      const {width,height}=el.getBBox();
      return {width,height,d:el.getAttribute("d"),fill:el.getAttribute("fill")};
    });
    if(!n) assert.match(dims.d,/ L.* L/);
    if(n===1) assert(dims.width>80 && Math.abs(dims.width-dims.height)<1);
    if(n===2) assert(dims.width>80 && dims.height<1);
    if(n===3) assert(dims.fill && dims.d.endsWith(" Z"));
  }
  await key("Control+z");await key("Meta+z");assert.equal(await paths.count(),3);
  await key("p");
  assert.equal(await paths.count(),3,"putting the pen away hid annotations");
  assert.deepEqual(await rect(),original);
  await key("Tab");
  assert(await p.locator(".trr-drawbar").isHidden());
  assert(await p.evaluate(()=>document.activeElement.matches("button:focus-visible,select:focus-visible")));
  await key("x");assert.equal(await paths.count(),0);
  await key("l");assert(await p.locator(".trr-spot").isVisible());await key("q");
}
async function journey(p,touch) {
  if(touch) await p.locator("[data-lang-toggle=en]").click();
  await click(p,"start");await settle(p,"opening");await screen(p,true);
  await pointer(p,"next","contents",0,touch);
  await pointer(p,"agenda","walk8",7,touch);
  await pointer(p,"next","review_c",0,touch);
  await pointer(p,"case","low",0,touch);
  await pointer(p,"back","review_c",0,touch);
  await pointer(p,"chapter","walk1",0,touch);
  await pointer(p,"segment","walk1",0,touch);
  await rail(p);
  await p.keyboard.press("g");await pointer(p,"thumbnail","walk1",3,touch);
  assert.equal(await p.locator(".trr-picker [aria-current]").getAttribute("data-page"),"walk1");
  await p.keyboard.press("Escape");await screen(p,true);
  await draw(p,touch);
  await click(p,"inspect");await screen(p,false);
  await p.locator(".trr-launch "+action("resume")).click();await settle(p,"walk1");await screen(p,true);
  await p.keyboard.press("Escape");await screen(p,false);
  await p.locator(".trr-show").waitFor({state:"hidden"});
  await click(p,"here");await screen(p,true);
  await click(p,"close");await screen(p,false);
}
async function exitSignals(p) {
  const key=k=>p.keyboard.press(k);
  const begin=async()=>{await click(p,"start");await settle(p,"opening");await screen(p,true)};
  const closed=async()=>p.waitForFunction(()=>!document.fullscreenElement &&
    document.querySelector(".trr-show").hidden && !document.querySelector(".report-shell").inert);
  await begin();await p.evaluate(()=>document.exitFullscreen());await closed();
  await begin();await click(p,"options");await click(p,"fullscreen");await screen(p,false);
  await settle(p,"opening");await key("Escape");await closed();
  await begin();await key("g");await key("Escape");
  await p.evaluate(()=>document.exitFullscreen());await screen(p,false);
  await settle(p,"opening");assert(await p.locator(".trr-picker").isHidden());
  await key("Escape");await closed();
  await begin();await click(p,"options");await p.evaluate(()=>document.exitFullscreen());
  await p.locator(".trr-view-options").waitFor({state:"hidden"});
  await key("Escape");await settle(p,"opening");await key("Escape");await closed();
}
async function alternative(p,mode) {
  await p.evaluate(mode=>{
    const show=document.querySelector(".trr-show");
    if(mode==="missing") show.requestFullscreen=undefined;
    if(mode==="denied") show.requestFullscreen=()=>Promise.reject(new Error("denied"));
    if(mode==="external") document.addEventListener("click",()=>document.documentElement.requestFullscreen(),{once:true,capture:true});
    if(mode==="delayed") {
      const native=show.requestFullscreen.bind(show);
      show.requestFullscreen=()=>{
        const entry=native();
        queueMicrotask(()=>document.querySelector("[data-trr-action=close]").click());
        window.testEntry=entry;
        return entry;
      };
    }
  },mode);
  if(mode==="external") {
    await p.locator(".hero h1").click();
    await p.waitForFunction(()=>document.fullscreenElement===document.documentElement);
  }
  await click(p,"start");
  if(mode==="delayed") {
    await p.evaluate(()=>window.testEntry);
    await screen(p,false);assert(await p.locator(".trr-show").isHidden());
    return;
  }
  await settle(p,"opening");await click(p,"next");await settle(p,"contents");
  if(mode==="external") {
    await click(p,"close");
    assert(await p.evaluate(()=>document.fullscreenElement===document.documentElement));
  } else {
    await screen(p,false);
    await click(p,"options");await click(p,"fullscreen");
    await p.locator(".trr-notice").waitFor();await click(p,"close");
  }
}
run(async()=>{
  const b=await browser();
  try {
    for(const touch of [false,true]) {
      const p=await open(b,touch?{width:390,height:844}:{width:1440,height:900},touch);
      try {await checks("native start, jump, pen, resume, here: "+(touch?"touch EN":"mouse ZH"),()=>journey(p,touch))}
      catch(err) {await shot(p,"failure");throw err}
      finally {await p.context().close()}
    }
    const q=await open(b);
    try {await checks("native exit, explicit windowed mode, layer before/after native exit",()=>exitSignals(q))}
    finally {await q.context().close()}
    for(const mode of ["missing","denied","external","delayed"]) {
      const p=await open(b);
      try {await checks("fullscreen: "+mode,()=>alternative(p,mode))}
      finally {await p.context().close()}
    }
  } finally {await b.close()}
});
