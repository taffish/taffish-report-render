// Real multi-stage NGL checks: node tests/browser-models.cjs long/report.html NEW_DIRECTORY [--stress]
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {browser,run,open,checks,shot,action,look,click,evidence}=require("./browser-presentation.cjs");
const see=(p,id)=>look(p,"review",id);
const active=p=>p.evaluate(()=>window.TrrStructure.activeCount());
const models=p=>p.locator(".trr-model");
const start=async p=>{
  await p.locator(".trr-launch select").selectOption("review");
  await click(p,"start");
  await see(p,"page16");
};
async function desktop(p) {
  const cards=models(p), a=cards.first(), b=cards.nth(1), viewer=a.locator(".trr-model-view");
  // NGL may finish high-quality antialiasing after reporting an operable first
  // frame. Require the same pixels three times before comparing two cameras.
  const hash=async card=>{
    let prior, same=0;
    const samples=[];
    for (let pass=0;pass<12;pass++) {
      const sample=crypto.createHash("sha256").update(await card.locator(".trr-model-stage canvas").screenshot()).digest("hex");
      samples.push(sample);
      same=sample===prior?same+1:0;
      if (same===2) {
        (evidence.cameraSamples??=[]).push(samples);
        return sample;
      }
      prior=sample;
    }
    assert.fail("NGL canvas did not stabilize: "+JSON.stringify(samples));
  };
  await checks("real NGL rendered, three distinct viewers, no shim",async()=>{
    await start(p);
    await shot(p,"models");
    evidence.models=await cards.evaluateAll(els=>els.map(e=>({
      id:e.dataset.component, runtime:e.dataset.runtime,
      controls:Array.from(e.querySelectorAll("[data-structure-model-toggle]"),c=>c.value),
      metric:e.querySelector(".trr-metrics").innerText,
      chains:Array.from(e.querySelectorAll(".trr-model-controls select option"),o=>o.value)
    })));
    assert.equal(evidence.models.length,3);
    for (const [i,m] of evidence.models.entries()) {
      assert.equal(m.id,"overlay16_"+i);
      assert.equal(m.runtime,"ngl");
      assert.deepEqual(m.controls,["model0","model1"]);
      assert(m.chains.includes("A"));
      assert.match(m.metric,/39 sites/);
      assert.match(m.metric,/0–39/);
    }
    assert.equal(await active(p),3);
    assert(!await p.evaluate(()=>Array.from(document.querySelector("#trr-resources").content.querySelectorAll("[data-structure-payload]"))
      .some(s=>JSON.parse(s.textContent).runtimeShim)));
    await click(p,"picker");assert.equal(await active(p),3);await p.keyboard.press("Escape");
  });
  await checks("drag changes only one canvas; first arrow key navigates",async()=>{
    const area=await viewer.boundingBox(),x=area.x+area.width*.45,y=area.y+area.height*.45;
    const prior=[await hash(a),await hash(b)];
    await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+100,y+60,{steps:12});await p.mouse.up();
    const after=[await hash(a),await hash(b)];
    evidence.drag={prior,after};
    await shot(p,"drag");
    assert.notEqual(after[0],prior[0]);assert.equal(after[1],prior[1]);
    await p.keyboard.press("ArrowRight");await see(p,"page14");assert.equal(await active(p),3);
  });
  await checks("keyboard-only model rotation and reset, focus leaves viewer, model and chain controls",async()=>{
    await p.locator('.trr-segments button').last().focus();
    await p.keyboard.press("Tab");
    assert(await viewer.evaluate(el=>document.activeElement===el));
    const before=await hash(a);
    await p.keyboard.press("ArrowRight");await see(p,"page14");
    assert.notEqual(await hash(a),before);
    await p.keyboard.press("0");await see(p,"page14");
    const toggle=a.locator("[data-structure-model-toggle]").first();
    await toggle.uncheck();assert(!await toggle.isChecked());
    await toggle.check();
    await a.locator(".trr-model-controls select").last().selectOption("A");
    await a.locator(action("expand-model")).click();
    assert.equal(await p.locator(".trr-model:visible").count(),1);
    await a.locator(action("expand-model")).click();
    assert.equal(await p.locator(".trr-model:visible").count(),3);
    await p.keyboard.press("ArrowRight");await see(p,"page01");
    assert.equal(await active(p),0);
    await click(p,"close");assert.equal(await active(p),0);
  });
  await checks("enter/leave lifecycle and no stale stage on cancellation",async()=>{
    const loops=process.argv.includes("--stress")?20:2;
    evidence.lifecycle=[];
    for(let i=0;i<loops;i++) {
      await start(p);
      const mounted=await active(p);
      assert.equal(mounted,3);
      if (process.argv.includes("--settle")) {
        await p.locator('.trr-segments [data-page="page14"]').click();
        await see(p,"page14");
        await click(p,"close");
      } else {
        await p.evaluate(()=>{
          document.querySelector('.trr-segments [data-page="page14"]').click();
          document.querySelector('[data-trr-action="close"]').click();
        });
      }
      const released=await active(p);
      evidence.lifecycle.push({mounted,released,settled:process.argv.includes("--settle")});assert.equal(released,0);
    }
  });
}
async function narrow(p) {
  await checks("touch emulation: one active stage, previews, indicators and orientation",async()=>{
    await start(p);assert.equal(await active(p),1);
    assert.equal(await p.locator('.trr-model[data-runtime="preview"]').count(),2);
    const card=models(p).last();
    await card.locator(".trr-model-view").tap();
    await p.locator('.trr-model[data-component="overlay16_2"][data-runtime="ngl"]').waitFor({timeout:22000});
    assert.equal(await active(p),1);
    await card.locator(action("expand-model")).tap();
    assert.equal(await p.locator(".trr-model:visible").count(),1);
    await card.locator(action("expand-model")).tap();
    await card.locator("dl").scrollIntoViewIfNeeded();
    await shot(p,"narrow");
    assert.match(await card.locator("dl").innerText(),/39 sites/);
    await p.setViewportSize({width:844,height:390});await see(p,"page16");
    assert.equal(await active(p),1);
    await p.setViewportSize({width:1440,height:900});await see(p,"page16");
    await p.waitForFunction(()=>window.TrrStructure.activeCount()===3);
    await click(p,"close");assert.equal(await active(p),0);
  });
}
async function fallback(p) {
  await checks("WebGL disabled: fallback is not counted as NGL",async()=>{
    await start(p);
    await shot(p,"fallback");
    assert.equal(await active(p),0);
    assert.equal(await p.locator('.trr-model[data-runtime="fallback"]').count(),3);
    for(const card of await models(p).all()) {
      assert.match(await card.locator(".trr-model-status").innerText(),/内置|fallback|built.in/i);
      assert(await card.locator("canvas[data-structure-canvas]").isVisible());
    }
    await click(p,"close");
  });
}
run(async()=>{
  const b=await browser();
  let p;
  try {
    p=await open(b);await desktop(p);
    await p.context().close();
    p=await open(b,{width:390,height:844},true);await narrow(p);
  } catch(e) {if(p) await shot(p,"failure");throw e;}
  finally {await b.close();}
  if (evidence.engine==="chromium") {
    const noGL=await browser({args:["--disable-webgl"]});
    try {await fallback(await open(noGL));} finally {await noGL.close();}
  }
});
