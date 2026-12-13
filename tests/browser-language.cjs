// node tests/browser-language.cjs EDITORIAL_REPORT.html NEW_DIRECTORY
// Exercise actual language-specific images, not just translated controls.
const assert=require("node:assert/strict");
const {browser,open,run,evidence,checks,click,action,shot}=require("./browser-presentation.cjs");

const buttons=deck=>deck?action("language"):".language-switch [data-lang-toggle]";
const button=(deck,lang)=>buttons(deck)+"["+(deck?"data-trr-lang":"data-lang-toggle")+"="+lang+"]";
const capture=(p,id)=>shot(p,evidence.testing+"-"+id);
const settled=p=>p.waitForFunction(()=>!document.querySelector(".trr-show[data-loading]") &&
  !document.getAnimations().some(a=>["trr-page-enter","trr-reader-enter"].includes(a.id)));
const slide=async(p,id)=>{
  await p.locator(".trr-show[data-slide="+id+"]:not([hidden]):not([data-loading])").waitFor();
  await settled(p);
};

async function inspect(p,deck,lang,images){
  await settled(p);
  // Hover should not be mistaken for the persistent selected state.
  await p.mouse.move(1,1);
  const state=await p.evaluate(({selector,deck})=>{
    const $=q=>document.querySelector(q),root=document.documentElement;
    const image=$(deck?".trr-page .trr-figure img":"#setting img");
    const frame=deck?$(".trr-show"):root;
    return {language:root.dataset.lang,heading:$(deck?".trr-page h2":".hero h1").innerText,
      image:image.src,alt:image.alt,overflow:frame.scrollWidth-frame.clientWidth,
      controls:[...document.querySelectorAll(selector)].map(b=>{
        const {x,y,width,height}=b.getBoundingClientRect();
        return {code:b.dataset.trrLang||b.dataset.langToggle,label:b.innerText.trim(),pressed:b.getAttribute("aria-pressed"),
          hit:b.contains(document.elementFromPoint(x+width/2,y+height/2)),box:[x,y,width,height],
          background:getComputedStyle(b).backgroundColor};
      })};
  },{selector:buttons(deck),deck});
  const {image,...rec}=state;
  evidence.cells.push({deck,...rec});
  assert.equal(rec.language,lang);
  assert(rec.overflow<=1);
  const narrow=evidence.testing==="compact";
  assert.deepEqual(rec.controls.map(b=>b.code),["zh","en"]);
  assert.deepEqual(rec.controls.map(b=>b.label),narrow?["中","EN"]:["中文","English"]);
  for(const b of rec.controls){
    assert.equal(b.pressed,String(b.code===lang));
    assert(b.hit && b.box[2]>=24 && b.box[3]>=24,"unusable language control");
  }
  assert.notEqual(rec.controls[0].background,rec.controls[1].background,"missing visual selection");
  const zh=lang==="zh";
  assert.match(rec.heading,deck?(zh?/步行、遮阴/:/Walking, shade/):(zh?/滨水绿道/:/Summer shade/));
  assert.match(rec.alt,zh?/每公里分为五段/:/Each route has five/);
  assert.match(image,/^data:image\//);
  if(!images[lang] && !deck) images[lang]=image;
  assert(image===images[lang],"wrong language image");
}

// Start observing in the document before delivering native input. The show
// may still be decoding images; sample only the newly committed frame.
async function change(p,deck,lang,{keyboard=false,reduced=false}={}){
  const target=p.locator(button(deck,lang));
  if(keyboard) await target.focus();
  const observer=await p.evaluateHandle(deck=>{
    const show=document.querySelector(".trr-show"),id=deck?"trr-page-enter":"trr-reader-enter";
    return {done:new Promise(resolve=>{
      window.addEventListener("taffish-language-changed",()=>{
        const start=performance.now();
        function commit(){
          if(show.hasAttribute("data-loading") && performance.now()-start<3000) return requestAnimationFrame(commit);
          const animation=document.getAnimations().find(a=>a.id===id);
          const target=animation?.effect.target;
          const frames=[],duration=animation?.effect.getTiming().duration||0;
          function tick(){
            frames.push(target?Number(getComputedStyle(target).opacity):1);
            if(animation && animation.playState==="running" && performance.now()-start<3500)
              requestAnimationFrame(tick);
            else resolve({frames,duration});
          }
          tick();
        }
        queueMicrotask(commit);
      },{once:true});
    })};
  },deck);
  if(keyboard)await p.keyboard.press("Enter");
  else await target.click();
  const result=await observer.evaluate(w=>Promise.race([w.done,new Promise((_,reject)=>
    setTimeout(()=>reject(Error("no language event")),4500))]));
  await observer.dispose();
  await settled(p);
  evidence.cells.push({deck,lang,keyboard,reduced,...result});
  if(keyboard)assert(await target.evaluate(b=>document.activeElement===b),"lost keyboard focus");
  assert.equal(result.duration,reduced?0:160);
  assert.equal(result.frames.at(-1),1);
  assert(result.frames.every(v=>v>=.5&&v<=1));
  if(!reduced)assert(result.frames.some(v=>v>result.frames[0]&&v<1),"no intermediate opacity");
}

async function burst(p,deck){
  await p.evaluate(keys=>{for(const selector of keys)document.querySelector(selector).click();},
    ["en","zh","en","zh"].map(lang=>button(deck,lang)));
  await settled(p);
  if(deck)assert.equal(await p.locator(".trr-page").count(),1);
}

async function drawAndPan(p){
  await p.keyboard.press("w");
  await p.keyboard.press("Tab");
  await p.locator('.trr-drawbar [data-shape="1"][aria-pressed=true]').waitFor();
  const {x,y,width:w,height:h}=await p.locator(".trr-stage").boundingBox();
  await p.mouse.move(x+.32*w,y+.38*h);
  await p.mouse.down();
  await p.mouse.move(x+.51*w,y+.54*h,{steps:6});
  await p.mouse.up();
  await p.keyboard.press("w");
  await p.locator(".trr-zoom-value").fill("200");
  await p.keyboard.press("Enter");
  const map=p.locator(".trr-map");
  await map.waitFor();
  // Use the small navigator to move the camera away from both axes' midpoint.
  await map.focus();
  await p.keyboard.press("ArrowLeft");
  await p.keyboard.press("ArrowUp");
  await p.waitForFunction(()=>document.querySelector(".trr-map canvas").width>0);
}

async function camera(p,base){
  const rec=await p.evaluate(()=>{
    const $=q=>document.querySelector(q),stage=$(".trr-stage"),ink=$(".trr-ink");
    const r=ink.getBoundingClientRect(),path=ink.querySelector("path"),box=path?.getBoundingClientRect();
    return {slide:$(".trr-show").dataset.slide,number:$(".trr-number input").value,
      zoom:$(".trr-zoom-value").value,scale:new DOMMatrix(getComputedStyle($(".trr-page")).transform).a,
      map:!$(".trr-map").hidden,scroll:[stage.scrollLeft,stage.scrollTop],size:[stage.clientWidth,stage.clientHeight],
      marks:ink.querySelectorAll("path").length,path:path?.getAttribute("d"),
      relative:box&&[(box.x-r.x)/r.width,(box.y-r.y)/r.height,box.width/r.width,box.height/r.height]};
  });
  evidence.cells.push({camera:rec});
  assert.equal(rec.slide,"background");assert.equal(rec.number,"3");
  assert.equal(rec.zoom,"200%");assert.equal(rec.scale,2);assert(rec.map);
  assert.equal(rec.marks,1);assert.match(rec.path,/ H.* V.* Z$/);
  assert(rec.scroll.every((n,i)=>n>0 && n<rec.size[i]*.45),"expected a noncentral pan");
  if(base){
    assert(rec.scroll.every((n,i)=>Math.abs(n-base.scroll[i])<=1),"camera drift");
    assert(rec.relative.every((v,i)=>Math.abs(v-base.relative[i])<.003),"annotation drift");
  }
  return rec;
}

async function scenario(p,compact){
  const images={};
  await p.evaluate(()=>document.fonts.ready);
  await p.emulateMedia({reducedMotion:"no-preference"});
  if(compact){
    await p.evaluate(()=>scrollBy({top:document.querySelector(".hero").getBoundingClientRect().top-120,behavior:"instant"}));
    await p.locator(".trr-reader-shelf[data-pinned]").waitFor();
  }
  await checks("reader: segment labels, current language, motion and distinct localized artwork",async()=>{
    await inspect(p,false,"zh",images);await capture(p,"reader-zh");
    await change(p,false,"en",{keyboard:true});
    await inspect(p,false,"en",images);await capture(p,"reader-en");
    assert(images.zh!==images.en,"fixture must use different images");
    await change(p,false,"zh");
    await burst(p,false);await inspect(p,false,"zh",images);
  });
  await checks("show: two-way language and keyboard focus, no translation-only history",async()=>{
    await click(p,"start");await slide(p,"opening");
    await click(p,"next");await slide(p,"contents");
    await click(p,"next");await slide(p,"background");
    await inspect(p,true,"zh",images);await capture(p,"show-zh");
    const original=await p.locator(".trr-page").elementHandle();
    await p.locator(button(true,"zh")).click();
    assert(await original.evaluate(el=>el.isConnected && !document.querySelector(".trr-show[data-loading]")),
      "clicking the active language must not reconstruct the page");
    await original.dispose();
    await change(p,true,"en",{keyboard:true});
    await inspect(p,true,"en",images);await capture(p,"show-en");
    await change(p,true,"zh");
    await burst(p,true);await inspect(p,true,"zh",images);
  });
  await checks("zoom, off-center pan, rectangle, shared undo survive a localized redraw",async()=>{
    await drawAndPan(p);
    const initial=await camera(p);
    await change(p,true,"en");await camera(p,initial);
    await capture(p,"zoom-en");
    await change(p,true,"zh");await camera(p,initial);
    await burst(p,true);await camera(p,initial);
    await change(p,true,"en");await camera(p,initial);
    await p.keyboard.press("z");
    assert.equal(await p.locator(".trr-ink path").count(),0);
    await change(p,true,"zh");
    assert.equal(await p.locator(".trr-ink path").count(),0);
    await p.keyboard.press("0");
  });
  await checks("reduced motion, shared undo, Back to real preceding slide and reader inheritance",async()=>{
    await p.emulateMedia({reducedMotion:"reduce"});
    await p.waitForFunction(()=>matchMedia("(prefers-reduced-motion: reduce)").matches);
    await change(p,true,"en",{reduced:true});await inspect(p,true,"en",images);
    assert.equal(await p.locator(".trr-ink path").count(),0);
    await click(p,"back");await slide(p,"contents");
    await click(p,"close");
    await p.waitForFunction(()=>document.querySelector(".trr-show").hidden && !document.fullscreenElement &&
      !document.querySelector(".report-shell").inert);
    await p.evaluate(()=>scrollTo({top:0,behavior:"instant"}));
    await p.waitForFunction(()=>!document.querySelector(".trr-reader-shelf[data-pinned]"));
    await inspect(p,false,"en",images);
    await change(p,false,"zh",{reduced:true});await inspect(p,false,"zh",images);
  });
}
run(async()=>{
  const b=await browser(evidence.engine==="firefox"?{firefoxUserPrefs:{"full-screen-api.enabled":false}}:{});
  try{
    for(const compact of [false,true]){
      const p=await open(b,compact?{width:390,height:844}:undefined);
      evidence.testing=compact?"compact":"desktop";
      evidence.cells.push({testing:evidence.testing,environment:evidence.environment});
      try{await scenario(p,compact)}
      catch(error){await capture(p,"failure");throw error}
      finally{await p.context().close()}
    }
  } finally{await b.close()}
});
