// node tests/browser-language-variants.cjs REPORT.html NEW_DIR [--mono] [--classic]
// Render tests/browser/{mono,multi,multi-classic}.toml without postprocessing.
const assert=require("node:assert/strict");
const {browser,open,run,evidence,checks,click,action,shot}=require("./browser-presentation.cjs");

const mono=process.argv.includes("--mono"),classic=process.argv.includes("--classic");
const titles={zh:"语言示例",en:"Language example",ja:"言語の例"};
async function view(p,deck,code){
  // Gecko native fullscreen expands to the headless screen; do not count it as a phone.
  const width=await p.evaluate(()=>innerWidth);
  assert.equal(width,p.viewportSize().width);
  const control=p.locator(deck?".trr-show "+action("language"):".language-switch select");
  assert.equal(await p.locator("html").getAttribute("data-lang"),code);
  assert.equal(await p.locator(deck?".trr-page h2":".hero h1").innerText(),titles[code]);
  if(mono){
    assert.equal(await control.count(),0);
    assert(await p.locator(".language-switch").isHidden());
    return;
  }
  assert(await control.isVisible());
  assert.deepEqual(await control.locator("option").allTextContents(),["中文","English","日本語"]);
  assert.equal(await control.inputValue(),code);
  const box=await control.boundingBox();
  evidence.cells.push({deck,code,box});
  assert(box.width>=60 && box.x>=0 && box.x+box.width<=p.viewportSize().width);
  assert(await control.evaluate(s=>{const r=s.getBoundingClientRect();
    return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===s;}));
}
run(async()=>{
  const b=await browser(evidence.engine==="firefox"?{firefoxUserPrefs:{"full-screen-api.enabled":false}}:{});
  try{
    for(const width of [1440,390]){
      const p=await open(b,{width,height:900});
      try{
        await checks("language variants "+width,async()=>{
          await view(p,false,mono?"ja":"zh");
          if(!mono){
            await p.locator(".language-switch select").selectOption("ja");
            await view(p,false,"ja");
          }
          await shot(p,"reader-"+width);
          await click(p,"start");
          const ready=()=>p.locator(".trr-show[data-slide=opening]:not([data-loading])").waitFor();
          await ready();
          if(classic&&width<840)await click(p,"tools");
          await view(p,true,"ja");
          if(!mono){
            const menu=p.locator(".trr-show "+action("language"));
            await menu.focus();
            await menu.selectOption("en");
            await ready();
            assert(await menu.evaluate(el=>el===document.activeElement));
            await view(p,true,"en");
          }
          await shot(p,"show-"+width);
          if(classic&&width<840)await click(p,"tools");
          await click(p,"close");
          await p.waitForFunction(()=>document.querySelector(".trr-show").hidden);
          await view(p,false,mono?"ja":"en");
        });
      }finally{await p.context().close()}
    }
  }finally{await b.close()}
});
