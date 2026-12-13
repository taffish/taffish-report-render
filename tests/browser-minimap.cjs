// node tests/browser-minimap.cjs EDITORIAL_REPORT.html NEW_DIRECTORY
const assert=require("node:assert/strict");
const {browser,open,checks,run,click,shot,evidence}=require("./browser-presentation.cjs");
const map=p=>p.locator(".trr-map");
const stage=p=>p.locator(".trr-stage");
const pos=p=>stage(p).evaluate(s=>[s.scrollLeft,s.scrollTop]);
const ticket=p=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const slide=async(p,id)=>{
  await p.locator(".trr-show[data-slide="+id+"]:not([data-loading])").waitFor();
  await ticket(p);
};
async function zoom(p,n) {
  const input=p.locator(".trr-zoom-value");
  await input.fill(String(n));await input.press("Enter");
  await map(p).waitFor();
  await ticket(p);
}
async function verify(p,id) {
  await ticket(p);
  const result=await p.evaluate(()=>{
    const $=q=>document.querySelector(q),s=$(".trr-stage"),map=$(".trr-map");
    const m=map.getBoundingClientRect(),l=$(".trr-lens").getBoundingClientRect(),r=s.getBoundingClientRect();
    return {slide:$(".trr-show").dataset.slide,screen:[innerWidth,innerHeight],width:m.width,height:m.height,
      ratio:m.width/m.height/(s.scrollWidth/s.scrollHeight),
      dx:l.x-m.x-s.scrollLeft*m.width/s.scrollWidth,dy:l.y-m.y-s.scrollTop*m.height/s.scrollHeight,
      dw:l.width-s.clientWidth*m.width/s.scrollWidth,dh:l.height-s.clientHeight*m.height/s.scrollHeight,
      focus:map.matches(":focus-visible"),bounds:m.bottom<=r.bottom && m.top>=r.top && m.left>=r.left && m.right<=r.right,
      clean:getSelection().isCollapsed && !map.querySelector("button,input,select,a,[id],[tabindex]"),
      hit:map.contains(document.elementFromPoint(m.left+m.width/2,m.top+m.height/2))};
  });
  evidence.cells.push(result);
  assert.equal(result.slide,id);
  assert(result.bounds && result.clean && result.hit,JSON.stringify(result));
  assert(Math.abs(result.ratio-1)<.005,JSON.stringify(result));
  for(const key of ["dx","dy","dw","dh"]) assert(Math.abs(result[key])<1,JSON.stringify(result));
  return result;
}
// Pixel evidence from the offline miniature, not a second DOM or a first-figure placeholder.
async function content(p,selectors) {
  const scores=await p.evaluate(selectors=>{
    const canvas=document.querySelector(".trr-map canvas");
    const b=document.querySelector(".trr-page").getBoundingClientRect(), scale=canvas.width/b.width;
    return selectors.map(sel=>{
      const r=document.querySelector(".trr-page "+sel).getBoundingClientRect();
      const {data}=canvas.getContext("2d").getImageData((r.x-b.x)*scale,(r.y-b.y)*scale,
        Math.max(1,r.width*scale),Math.max(1,r.height*scale));
      let dark=0,colors=0;
      for(let i=0;i<data.length;i+=4) {
        if(data[i]+data[i+1]+data[i+2]<520) dark++;
        if(Math.max(data[i],data[i+1],data[i+2])-Math.min(data[i],data[i+1],data[i+2])>45) colors++;
      }
      return {sel,dark,colors};
    });
  },selectors);
  evidence.pixels??=[];
  evidence.pixels.push(...scores);
  for(const cell of scores) assert(cell.sel.includes("img")?cell.colors>60:cell.dark>8,JSON.stringify(cell));
}
async function interact(p) {
  const m=p.mouse;
  await click(p,"start");await slide(p,"opening");
  await p.keyboard.press("ArrowRight");await slide(p,"contents");
  await checks("text agenda, no extra live controls; release on slide change",async()=>{
    await zoom(p,200);
    assert((await map(p).boundingBox()).width>=260,"desktop navigator too small");
    await verify(p,"contents");await content(p,["h2",".trr-agenda-list"]);
    await shot(p,"agenda");
    await p.keyboard.press("ArrowRight");await slide(p,"background");
    assert(await map(p).isHidden());
    assert.equal(await map(p).locator("canvas").evaluate(c=>c.width),0);
  });
  const go=async id=>{
    const input=p.locator(".trr-number input");
    await input.fill(id==="gap"?"11":"12");await input.press("Enter");await slide(p,id);
  };
  await checks("chart and table; both figures in the right positions at 500%",async()=>{
    await go("gap");await zoom(p,240);
    await verify(p,"gap");await content(p,["h2",".trr-figure img",".trr-table"]);
    await go("daily");await zoom(p,500);await verify(p,"daily");
    await content(p,["h2",".trr-figure:first-child img",".trr-figure:last-child img"]);
    await shot(p,"pair");
  });
  await checks("click, off-center lens grab, live dragging, clamp and release without selection",async()=>{
    const b=await map(p).boundingBox(), x=b.x+b.width*.22,y=b.y+b.height*.23;
    await m.click(x,y);await verify(p,"daily");
    const base=await pos(p);
    const dims=await stage(p).evaluate(s=>[s.scrollWidth,s.scrollHeight,s.clientWidth,s.clientHeight]);
    assert(Math.abs(base[0]-(.22*dims[0]-dims[2]/2))<dims[0]/b.width+1);
    assert(Math.abs(base[1]-(.23*dims[1]-dims[3]/2))<dims[1]/b.height+1);
    const lens=await p.locator(".trr-lens").boundingBox(), u=lens.x+6,v=lens.y+5;
    await m.click(u,v);
    assert((await pos(p))[0]<base[0]-100,"click inside the lens must also aim");
    await m.click(x,y);assert.deepEqual(await pos(p),base);
    await m.move(u,v);await m.down();assert.deepEqual(await pos(p),base);
    await m.move(u+63,v+31,{steps:6});
    const moved=await pos(p);
    assert(Math.abs(moved[0]-base[0]-63*dims[0]/b.width)<2);
    assert(Math.abs(moved[1]-base[1]-31*dims[1]/b.height)<2);
    await verify(p,"daily");await shot(p,"drag");
    await m.move(b.x-40,b.y-20,{steps:4});await m.up();
    assert.deepEqual(await pos(p),[0,0]);
    await m.move(x,y);assert.deepEqual(await pos(p),[0,0]);
    await m.dblclick(x,y);await verify(p,"daily");
    assert.equal(await p.locator(".trr-map[data-dragging]").count(),0);
  });
  await checks("keyboard focus, arrow pan and center without navigating",async()=>{
    await map(p).focus();const before=await pos(p);
    await p.keyboard.press("ArrowRight");assert((await pos(p))[0]>before[0]);
    assert((await verify(p,"daily")).focus);
    await p.keyboard.press("Enter");await verify(p,"daily");
    assert(await stage(p).evaluate(s=>Math.abs(s.scrollLeft*2+s.clientWidth-s.scrollWidth)<=1));
    const center=await pos(p);
    await p.keyboard.press("ArrowUp");assert((await pos(p))[1]<center[1]);
    await p.keyboard.press("Space");await verify(p,"daily");assert.deepEqual(await pos(p),center);
    await p.keyboard.press("0");assert(await map(p).isHidden());
    assert(await p.locator(".trr-show").evaluate(s=>s===document.activeElement));
  });
}
run(async()=>{
  const b=await browser(evidence.engine==="firefox"?{firefoxUserPrefs:{"full-screen-api.enabled":false}}:{});
  try {
    const p=await open(b);
    try {await interact(p);} catch(e) {await shot(p,"failure");throw e;}
    await p.context().close();
    for(const [width,height] of [[390,844],[667,375]]) {
      const narrow=await open(b,{width,height},true);
      await checks("responsive touch navigation "+width,async()=>{
        await click(narrow,"start");await slide(narrow,"opening");
        await zoom(narrow,300);await verify(narrow,"opening");
        await map(narrow).tap({position:{x:4,y:4}});
        assert.deepEqual(await pos(narrow),[0,0]);
        await verify(narrow,"opening");await shot(narrow,"touch-"+width);
      });
      await narrow.context().close();
    }
  } finally {await b.close();}
});
