// node tests/browser-edit-interrupt.cjs EDITORIAL_REPORT.html NEW_DIRECTORY
// Real drag gestures; explicitly inject only the otherwise host-dependent interruptions.
const assert=require("node:assert/strict");
const {browser,run,open,click,shot,evidence,checks}=require("./browser-presentation.cjs");

async function exercise(p) {
  const mouse=p.mouse, key=k=>p.keyboard.press(k), ink=p.locator(".trr-stage .trr-ink");
  const paths=()=>ink.locator("path").evaluateAll(items=>items.map(x=>x.getAttribute("d")));
  await click(p,"start");
  await p.locator(".trr-show[data-slide=opening]:not([data-loading])").waitFor();
  // Hold layout fixed across Esc, including browsers that reserve it to exit fullscreen.
  if(await p.evaluate(()=>!!document.fullscreenElement)) {
    await click(p,"options");await click(p,"fullscreen");
    await p.waitForFunction(()=>!document.fullscreenElement);
    if(await p.locator(".trr-view-options").isVisible()) await click(p,"options");
  }
  await p.evaluate(()=>{
    const stage=document.querySelector(".trr-stage");
    stage.addEventListener("pointerdown",e=>{window.pid=e.pointerId;window.endEvents=[];},true);
    for(const event of ["pointerup","pointercancel","lostpointercapture"]) {
      stage.addEventListener(event,()=>window.endEvents.push(event),true);
    }
  });
  await key("w");
  const start=[360,330],end=[720,490];
  const drag=async(a,b)=>{
    await mouse.move(...a);await mouse.down();await mouse.move(...b,{steps:3});
  };
  for(const shape of ["rectangle","line","arrow"]) {
    await key("Tab");
    await drag(start,end);await mouse.up();
    const original=await paths();assert.equal(original.length,1);
    const body=shape==="rectangle"?[540,330]:[540,410];
    const begin=async from=>{
      await mouse.click(...body);
      assert.equal(await ink.locator("circle").count(),shape==="rectangle"?4:2);
      await drag(from,[from[0]+46,from[1]-24]);
      const draft=await paths();
      assert.equal(draft.length,1);assert.notDeepEqual(draft,original);
      return draft;
    };
    for(const [part,from] of [["handle",end],["body",body]]) {
      await checks(shape+" "+part+": keep the last valid drag exactly once across interrupted releases",async()=>{
        for(const mode of ["lostpointercapture","pointercancel","blur","resize","buttons=0","pointerup"]) {
          const draft=await begin(from);
          if(mode!=="pointerup") {
            await p.evaluate(({mode,x,y})=>{
              const stage=document.querySelector(".trr-stage"), pointerId=window.pid;
              if(!stage.hasPointerCapture(pointerId)) throw Error("missing capture before "+mode);
              if(mode==="lostpointercapture") stage.releasePointerCapture(pointerId);
              else if(mode==="blur" || mode==="resize") window.dispatchEvent(new Event(mode));
              else stage.dispatchEvent(new PointerEvent(mode==="buttons=0"?"pointermove":mode,{
                pointerId,bubbles:true,buttons:0,isPrimary:true,clientX:x,clientY:y
              }));
            },{mode,x:from[0]+46,y:from[1]-24});
            // Flush pending capture loss and deliver an unrelated position before the late up.
            await mouse.move(from[0]+71,from[1]+32);
          }
          await mouse.up();
          await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
          const after=await paths(), events=await p.evaluate(()=>window.endEvents);
          evidence.cells.push({shape,part,mode,events,draft,after});
          if(mode==="lostpointercapture") assert.equal(events[0],mode);
          assert.deepEqual(after,draft,[shape,part,mode].join(" "));
          await key("z");assert.deepEqual(await paths(),original,"single undo must restore the original");
        }
      });
    }
    await checks(shape+": invalid final size preserves draft; Esc and returning to origin add no undo",async()=>{
      const draft=await begin(end);
      await mouse.move(start[0]+1,start[1]);await mouse.up();
      assert.deepEqual(await paths(),draft,"a sub-two-pixel shape must not erase the last valid preview");
      await key("z");assert.deepEqual(await paths(),original);
      await begin(end);await key("Escape");await mouse.up();
      assert.deepEqual(await paths(),original);
      await begin(body);await mouse.move(...body);await mouse.up();
      assert.deepEqual(await paths(),original);
      await key("z");assert.deepEqual(await paths(),[],"no-op edits should not consume undo");
    });
  }
}
run(async()=>{
  const b=await browser();
  try {
    const p=await open(b);
    try {await exercise(p);}
    catch(err) {await shot(p,"failure");throw err;}
  } finally {await b.close();}
});
