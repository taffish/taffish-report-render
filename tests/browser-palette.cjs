// node tests/browser-palette.cjs EDITORIAL_REPORT.html NEW_DIRECTORY [--dark] [--teal|--custom]
// --custom is the violet/copper example; surface intentionally inherits both defaults.
const assert=require("node:assert/strict");
const {browser,open,run,evidence,checks,click,action,shot}=require("./browser-presentation.cjs");
const palette=process.argv.includes("--teal")?"teal":process.argv.includes("--custom")?"custom":"taffish";
const initial=process.argv.includes("--dark")?"dark":"light";
const capture=(p,id)=>shot(p,evidence.testing+"-"+id);
const reverse=mode=>mode==="light"?"dark":"light";
const colors={
  taffish:{light:["f8f6f0","ffffff","0b4fb3","a66f4c"],dark:["0d111a","141a25","96bfff","d49e77"]},
  custom:{light:["f7f3fb","ffffff","70429b","976332"],dark:["181320","141a25","d5afff","f3c28f"]},
  teal:{light:["eef5f4","ffffff","f3f7f5"],dark:["0c171b","172124","0e1917"]}
}[palette];
const rgb=hex=>"rgb("+hex.match(/../g).map(s=>parseInt(s,16)).join(", ")+")";
const themeButton=(mode,deck)=>deck?action("theme-"+mode):'.trr-reader-shelf [data-trr-mode="'+mode+'"]';
const settled=p=>p.waitForFunction(()=>!document.documentElement.hasAttribute("data-theme-changing") &&
  !document.getAnimations().some(a=>["trr-page-enter","trr-reader-enter"].includes(a.id)));
const page=(p,id)=>p.locator('.trr-show[data-slide="'+id+'"]:not([hidden]):not([data-loading])').waitFor();
const close=async p=>{
  await click(p,"close");
  await p.waitForFunction(()=>document.querySelector(".trr-show").hidden && !document.fullscreenElement &&
    !document.querySelector(".report-shell").inert);
  await settled(p);
};
async function sample(p,mode,deck=false,preference=mode) {
  await settled(p);
  const s=await p.evaluate(deck=>{
    const $=q=>document.querySelector(q),style=q=>getComputedStyle($(q)),html=document.documentElement;
    const show=$(".trr-show");
    const art=$(deck?".trr-page .trr-body img":"#chart1 img");
    const filtered=[];
    for(let node=art;node;node=node.parentElement){
      const c=getComputedStyle(node);
      if(c.filter!=="none" || c.mixBlendMode!=="normal" || +c.opacity!==1) filtered.push([node.tagName,c.filter,c.opacity,c.mixBlendMode]);
    }
    return {palette:html.dataset.palette,mode:html.dataset.theme,preference:html.dataset.themeMode,
      backdrop:style(deck?".trr-show":"body").backgroundColor,
      surface:style(deck?".trr-palette":".trr-roadmap").backgroundColor,
      primary:style(deck?'[data-trr-action="next"]':".report-main > .section[data-section-depth='1']").borderTopColor,
      accent:style(".hero").borderTopColor,slide:deck?show.dataset.slide:null,
      overflow:deck?show.scrollWidth-show.clientWidth:html.scrollWidth-innerWidth,
      image:art?.currentSrc,filtered};
  },deck);
  const image=s.image;delete s.image;
  evidence.cells.push(s);
  const [bg,surface,primary,accent]=colors[mode].map(rgb);
  assert.equal(s.palette,palette);
  assert.equal(s.mode,mode);assert.equal(s.preference,preference);
  assert.equal(s.backdrop,deck&&palette==="teal"?primary:bg);
  assert.equal(s.surface,surface);
  if(palette!=="teal"){
    assert.equal(s.primary,primary,"primary action or section border");
    assert.equal(s.accent,accent,"reader masthead accent");
  }
  assert(s.overflow<=1);assert.match(image,/^data:image\//);assert.deepEqual(s.filtered,[]);
  assert.equal(await p.locator(themeButton(preference,deck)).getAttribute("aria-pressed"),"true");
  return image;
}

// Observe before sending a real input: a host round-trip, much less a PNG
// export, can otherwise consume the whole transition interval.
async function change(p,mode,deck=false,animated=true) {
  const watch=await p.evaluateHandle(deck=>{
    const $=q=>document.querySelector(q),root=document.documentElement;
    const backdrop=deck?$(".trr-show"):document.body;
    const parts=deck?[".trr-title",".trr-palette",".trr-footer",".trr-nav",".trr-page"]:[".trr-reader-shelf",".hero",".trr-roadmap"];
    const position=()=>[scrollX,scrollY,...parts.flatMap(q=>{
      const {x,y,width,height}=$(q).getBoundingClientRect();
      return [x,y,width,height];
    })];
    const before=position(),color=()=>getComputedStyle(backdrop).backgroundColor;
    const frames=[color()];
    return {done:new Promise(resolve=>{
      window.addEventListener("trr-theme-changed",()=>{
        const moving=root.hasAttribute("data-theme-changing"),started=performance.now();
        let delta=0;
        function sampleFrame() {
          frames.push(color());
          delta=Math.max(delta,...position().map((n,i)=>Math.abs(n-before[i])));
          if(root.hasAttribute("data-theme-changing") && performance.now()-started<2000)requestAnimationFrame(sampleFrame);
          else resolve({frames,delta,moving,ms:Math.round(performance.now()-started)});
        }
        requestAnimationFrame(sampleFrame);
      },{once:true});
    })};
  },deck);
  await p.locator(themeButton(mode,deck)).click();
  const result=await watch.evaluate(w=>Promise.race([w.done,new Promise((_,reject)=>
    setTimeout(()=>reject(Error("no theme change event")),3500))]));
  await watch.dispose();
  evidence.cells.push({change:mode,deck,...result});
  const {frames,delta,moving}=result;
  assert.equal(moving,animated,"transition gate");
  assert.equal(frames.at(-1),rgb(colors[mode][deck && palette==="teal"?2:0]));
  assert.notEqual(frames[0],frames.at(-1));
  if(animated) assert(new Set(frames).size>=3,"missing intermediate background frame");
  else assert(frames.slice(1).every(c=>c===frames.at(-1)),"reduced motion must be immediate");
  assert(delta<=.5,"theme changed scroll or control geometry by "+delta+"px");
}

// A committed slide should never become invisible; the old page stays up
// until the selected page is ready. Record from the commit, not from click().
async function advance(p,from,to,reduced=false){
  const monitor=await p.evaluateHandle(to=>{
    const show=document.querySelector(".trr-show");
    const controls=()=>[".trr-title",".trr-palette",".trr-nav",".trr-footer"].flatMap(q=>{
      const {x,y,width,height}=show.querySelector(q).getBoundingClientRect();
      return [x,y,width,height];
    });
    const initial=controls(),frames=[];
    const contents=()=>show.querySelector(".trr-page:not(.trr-preparing)");
    let delta=0;
    return {done:new Promise(resolve=>{
      const observer=new MutationObserver(()=>{
        if(show.dataset.slide!==to)return;
        observer.disconnect();
        const el=contents(),begin=performance.now();
        const animation=el.getAnimations().find(a=>a.id==="trr-page-enter");
        const duration=animation?.effect.getTiming().duration||0;
        function tick(){
          frames.push(Number(getComputedStyle(el).opacity));
          delta=Math.max(delta,...controls().map((v,i)=>Math.abs(v-initial[i])));
          if(animation && animation.playState!=="finished" && performance.now()-begin<2000)
            requestAnimationFrame(tick);
          else resolve({duration,frames,delta});
        }
        tick();
      });
      observer.observe(show,{attributes:true,attributeFilter:["data-slide"]});
    })};
  },to);
  await click(p,"next");await page(p,to);
  const rec=await monitor.evaluate(w=>Promise.race([w.done,new Promise((_,reject)=>
    setTimeout(()=>reject(Error("missing page frames")),3500))]));
  await monitor.dispose();
  evidence.cells.push({from,to,reduced,...rec});
  assert(rec.delta<=.5,"page controls moved");
  assert(rec.frames.every(n=>n>=.5 && n<=1) && rec.frames.at(-1)===1,"blank or dim frame");
  if(reduced) assert.equal(rec.duration,0,"unexpected reduced motion animation");
  else {
    assert(rec.duration>0 && rec.duration<=250);
    assert(rec.frames.some(v=>v<1 && v>rec.frames[0]),"no intermediate slide frame");
  }
}

async function burst(p,delta,to){
  // Every requested step counts, but pages that never committed must not be in history.
  const result=await p.evaluate(delta=>{
    const show=document.querySelector(".trr-show");
    const prior=show.dataset.slide;
    const next=show.querySelector('[data-trr-action=next]');
    for(let i=0;i<delta;i++) next.click();
    return {prior,request:show.dataset.loading,held:show.dataset.slide,
      visible:show.querySelectorAll(".trr-page:not(.trr-preparing)").length};
  },delta);
  evidence.cells.push({burst:result});
  assert.equal(result.held,result.prior);assert.equal(result.visible,1);assert.equal(result.request,to);
  await page(p,to);await settled(p);
  assert.equal(await p.locator(".trr-page").count(),1);
  await click(p,"back");await page(p,result.prior);await settled(p);
}

async function checkReport(p,compact){
  const other=reverse(initial);
  await p.evaluate(()=>document.fonts.ready);
  await p.emulateMedia({reducedMotion:"no-preference"});
  await checks("editorial palette: real backgrounds, action, accent and stable source image",async()=>{
    const src=await sample(p,initial);
    await capture(p,"read-"+initial);
    if(!compact)await p.evaluate(()=>window.scrollTo({top:320,behavior:"instant"}));
    await change(p,other);
    assert.equal((await sample(p,other))===src,true,"reader image changed");
    await p.evaluate(()=>window.scrollTo({top:0,behavior:"instant"}));
    await capture(p,"read-"+other);
    await p.evaluate(()=>{
      const on=m=>document.querySelector('.trr-reader-shelf [data-trr-mode="'+m+'"]').click();
      on("light");on("dark");on("light");on("dark");
    });
    await sample(p,"dark");
  });
  await checks("remember dark in this session, print white without tools and restore dark",async()=>{
    const storage=await p.evaluate(()=>{try{return sessionStorage.getItem("taffish-report-theme-mode")}catch{return "unavailable"}});
    evidence.cells.push({storage});
    if(storage!=="unavailable"){
      assert.equal(storage,"dark");
      await p.reload();await p.locator(action("start")).waitFor();
      await sample(p,"dark");
    }
    await p.emulateMedia({media:"print"});
    assert.equal(await p.evaluate(()=>getComputedStyle(document.body).backgroundColor),rgb("ffffff"));
    assert.equal(await p.locator(".trr-reader-shelf:visible").count(),0);
    assert.equal(await p.locator(".report-main .plot-card:visible").count(),9);
    await p.emulateMedia({media:"screen"});await sample(p,"dark");
  });
  await checks("rapid next, last request wins, no phantom back entry; real motion frames",async()=>{
    await click(p,"start");await page(p,"opening");await settled(p);
    await burst(p,3,"walk1");
    await advance(p,"opening","contents");
    await p.locator(action("agenda")).first().click();await page(p,"walk1");await settled(p);
  });
  await checks("presentation inherits dark, preserves frame and artwork across both modes",async()=>{
    const src=await sample(p,"dark",true);
    await capture(p,"show-dark");
    await change(p,"light",true);
    assert.equal((await sample(p,"light",true))===src,true,"slide image changed");
    await capture(p,"show-light");
    await change(p,"dark",true);
    await advance(p,"walk1","walk2");
    await burst(p,2,"walk4");
  });
  await checks("system preference live in deck and reader, reduced motion has no fade",async()=>{
    await p.emulateMedia({colorScheme:"light",reducedMotion:"reduce"});
    await p.waitForFunction(()=>matchMedia("(prefers-reduced-motion: reduce)").matches);
    await change(p,"light",true,false);
    await advance(p,"walk2","walk3",true);
    await click(p,"options");await click(p,"theme-system");
    await sample(p,"light",true,"system");
    await p.emulateMedia({colorScheme:"dark"});
    await p.locator("html[data-theme=dark]").waitFor();
    await sample(p,"dark",true,"system");
    await close(p);
    await sample(p,"dark",false,"system");
    await p.emulateMedia({colorScheme:"light"});
    await p.locator("html[data-theme=light]").waitFor();
    await sample(p,"light",false,"system");
  });
}
run(async()=>{
  // The fixed native headless Firefox fullscreen size would invalidate
  // the narrow case. Exercise it separately in the interaction suites.
  const b=await browser(evidence.engine==="firefox"?{firefoxUserPrefs:{"full-screen-api.enabled":false}}:{});
  try{
    for(const compact of [false,true]){
      const p=await open(b,compact?{width:390,height:844}:undefined);
      evidence.testing=compact?"compact":"desktop";
      evidence.cells.push({testing:evidence.testing,environment:evidence.environment});
      try{await checkReport(p,compact)}
      catch(err){await capture(p,"failure");throw err}
      finally{await p.context().close()}
    }
  } finally{await b.close()}
});
