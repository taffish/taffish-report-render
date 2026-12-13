// Chromium / Playwright + pngjs: node tests/browser-input.cjs LONG_REPORT.html NEW_DIRECTORY
// Run once per edition. Controlled keys exercise races at promise boundaries;
// separate real keys cover exit before and after fullscreenchange.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {PNG} = require("pngjs");
const {browser,run,open,checks,shot,look,click,evidence,out}=require("./browser-presentation.cjs");

function luminance(image,x,y) {
  const index=(y*image.width+x)*4;
  const value=i=>{
    const c=image.data[index+i]/255;
    return c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4;
  };
  return .2126*value(0)+.7152*value(1)+.0722*value(2);
}

// Compare actual changes and adjacent pixels around each border, clear of rounded corners.
// A canvas painted over a CSS outline can leave a few changed corner pixels.
function ring(before,after,rect) {
  const [left,top,right,bottom]=[rect.x,rect.y,rect.x+rect.width,rect.y+rect.height].map(Math.round);
  const side=(start,end,at)=>{
    let visible=0, minimum=Infinity;
    for (let s=start+10;s<end-10;s++) {
      let peak=1;
      for(let i=-6;i<=6;i++) {
        const [x,y]=at(s,i),l=luminance(after,x,y);
        if(l===luminance(before,x,y)) continue;
        for(const d of [-1,1]) {
          const neighbor=luminance(after,...at(s,i+d));
          peak=Math.max(peak,(Math.max(l,neighbor)+.05)/(Math.min(l,neighbor)+.05));
        }
      }
      if(peak>=3) visible++;
      minimum=Math.min(minimum,peak);
    }
    return {coverage:visible/(end-start-20), minimum};
  };
  return [
    side(left,right,(x,d)=>[x,top+d]),side(left,right,(x,d)=>[x,bottom+d]),
    side(top,bottom,(y,d)=>[left+d,y]),side(top,bottom,(y,d)=>[right+d,y])
  ];
}

async function focusRings(p) {
  evidence.modelFocus=[];
  await p.locator("[data-lang-toggle=en]").click();
  await p.locator(".trr-launch select").selectOption("review");
  await click(p,"start");await look(p,"review","page16");
  await p.keyboard.press("ArrowRight");await look(p,"review","page14");
  const viewers=p.locator('.trr-model[data-runtime="ngl"] .trr-model-view');
  assert.equal(await viewers.count(),3);
  assert.equal(await viewers.locator(".trr-model-stage canvas:visible").count(),3);
  const capture=async name=>{
    await shot(p,name);
    return PNG.sync.read(fs.readFileSync(path.join(out,name+".png")));
  };
  for(const theme of ["light","dark"]) {
    await p.locator(".trr-tools select:not([data-trr-deck]):has(option[value=system])").selectOption(theme);
    await p.waitForFunction(t=>document.documentElement.dataset.theme===t,theme);
    await p.locator(".trr-segments button").last().focus();
    const before=await capture(theme+"-before");
    for(let i=0;i<3;i++) {
      const viewer=viewers.nth(i);
      for(let key=0;key<25;key++) {
        await p.keyboard.press("Tab");
        if(await viewer.evaluate(el=>document.activeElement===el)) break;
      }
      assert(await viewer.evaluate(el=>document.activeElement===el && el.matches(":focus-visible")));
      const rect=await viewer.boundingBox();
      const after=await capture(theme+"-"+(i+1));
      const sides=ring(before,after,rect);
      evidence.modelFocus.push({theme,viewer:i+1,rect,sides});
      await p.keyboard.press("ArrowLeft");await look(p,"review","page14");
      await p.keyboard.press("0");
    }
  }
  await click(p,"close");
}

// Exit after successful entry, without waiting for the entry notification. Both
// fullscreenchange events may observe null. Do not mock state or either promise.
async function rapidExit(p,settled) {
  const probe=await p.locator(".trr-show").evaluateHandle((show,settled)=>{
    const restore=()=>{delete show.requestFullscreen;};
    const result={restore};
    show.requestFullscreen=new Proxy(show.requestFullscreen,{
      apply(request,target,args) {
        restore();
        const entry=Reflect.apply(request,target,args);
        result.done=entry.then(async()=>{
          // Give the renderer its own entry reaction, still before the next frame.
          await Promise.resolve();
          if(document.fullscreenElement!==show) throw Error("fullscreen entry missing");
          console.log("screen:"+JSON.stringify({event:"entry-resolved",time:performance.now(),active:true}));
          await document.exitFullscreen();
          if(settled) await new Promise(requestAnimationFrame);
          document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));
          await new Promise(requestAnimationFrame);
        });
        return entry;
      }
    });
    return result;
  },settled);
  try {
    await click(p,"fullscreen");
    await probe.evaluate(r=>r.done);
  } finally {
    await probe.evaluate(r=>r.restore());
    await probe.dispose();
  }
}

async function fullscreen(p) {
  const show=p.locator(".trr-show");
  evidence.fullscreen=[];
  const events=[];
  p.on("console",m=>{if(m.text().startsWith("screen:")) events.push(JSON.parse(m.text().slice(7)));});
  await p.evaluate(()=>{
    const trace=e=>console.log("screen:"+JSON.stringify({
      event:e.type,time:performance.now(),active:!!document.fullscreenElement,key:e.key
    }));
    for(const type of ["fullscreenchange","keydown"]) document.addEventListener(type,trace,true);
  });
  for(const order of ["promise","immediate","settled","key-first","rapid","rapid-settled"]) {
    await click(p,"start");await look(p,"complete","cover");
    const mark=events.length;
    const state=async on=>p.waitForFunction(on=>
      !!document.fullscreenElement===on &&
      document.querySelector('[data-trr-action="fullscreen"]').getAttribute("aria-pressed")===String(on),on);
    if(order.startsWith("rapid")) {
      await rapidExit(p,order==="rapid-settled");
    } else {
      await click(p,"fullscreen");
      await state(true);
      // Exercise a sustained session: a change timestamp at entry must not mask an exit race.
      const start=await p.evaluate(()=>performance.now());
      await p.waitForFunction(t=>!!document.fullscreenElement && performance.now()-t>=600,start);
      if(order==="promise") {
        await p.evaluate(async()=>{
          await document.exitFullscreen();
          document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));
        });
      } else {
        if(order!=="key-first") await p.evaluate(()=>document.exitFullscreen());
        if(order==="settled") await state(false);
        await p.keyboard.press("Escape");
      }
    }
    await p.waitForFunction(()=>!document.fullscreenElement && document.querySelector(".trr-show").hidden);
    await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    const stayed=await show.isVisible();
    const hasFocus=await show.evaluate(s=>s.contains(document.activeElement));
    const closed=await show.isHidden();
    evidence.fullscreen.push({order,stayed,closed,hasFocus,events:events.slice(mark)});
    if(!closed) await click(p,"close");
  }
}

run(async()=>{
  const b=await browser();
  try {
    for(const test of [fullscreen,focusRings]) {
      const p=await open(b,{width:1280,height:900});
      try {await test(p);} finally {await p.context().close();}
    }
    await checks("all model focus edges visibly contrast with neighbors",async()=>{
      assert(evidence.modelFocus.every(m=>m.sides.every(side=>side.coverage>=.95)));
    });
    await checks("one Escape returns to the reader before or after native exit notification",async()=>{
      const rows=evidence.fullscreen;
      for(const r of rows) {
        assert(!r.stayed&&!r.hasFocus&&r.closed,r.order);
        assert.equal(r.events.filter(e=>e.event==="keydown"&&e.key==="Escape").length,1,r.order);
      }
      const order=r=>r.events.findIndex(e=>e.event==="keydown")-r.events.findIndex(e=>e.event==="fullscreenchange"&&!e.active);
      assert(order(rows[0])<0 && !rows[0].events.find(e=>e.event==="keydown").active,
        "pending fullscreenchange race not exercised");
      assert(order(rows[2])>0,"settled exit not exercised");
      for(const r of rows.filter(r=>r.order.startsWith("rapid"))) {
        assert.equal(r.events[0]?.event,"entry-resolved");
        assert(r.events.some(e=>e.event==="fullscreenchange"&&!e.active));
        assert.deepEqual(r.events.filter(e=>e.event==="keydown").map(e=>[e.key,e.active]),
          [["Escape",false]]);
        assert(r.order==="rapid"?order(r)<0:order(r)>0,r.order+" ordering not exercised");
      }
    });
  } finally {await b.close();}
});
