// node tests/browser-edit-ink.cjs EDITORIAL_REPORT.html NEW_DIRECTORY
// Real mouse and keyboard input on the unmodified offline main or full edition.
const assert=require("node:assert/strict");
const {browser,run,open,checks,shot,click,action,evidence}=require("./browser-presentation.cjs");

const plus=([x,y],[dx,dy])=>[x+dx,y+dy];
const middle=([x,y],[u,v])=>[Math.round((x+u)/2),Math.round((y+v)/2)];
const corners=([x,y],[u,v])=>[[x,y],[x,v],[u,y],[u,v]];
const slide=(p,id)=>p.locator(".trr-show[data-slide="+id+"]:not([data-loading]):not([hidden])").waitFor();

async function interaction(p) {
  const key=k=>p.keyboard.press(k), mouse=p.mouse;
  const ink=p.locator(".trr-stage .trr-ink"), paths=ink.locator("path");
  const cursor=async point=>{
    await mouse.move(...point);
    return p.evaluate(([x,y])=>getComputedStyle(document.elementFromPoint(x,y)).cursor,point);
  };
  const marks=()=>paths.evaluateAll(items=>items.map(el=>el.getAttribute("d")));
  const at=async points=>{
    const found=await ink.locator("circle").evaluateAll(items=>items.map(el=>{
      const r=el.getBoundingClientRect();
      return [r.x+r.width/2,r.y+r.height/2,r.width,r.height];
    }));
    assert.equal(found.length,points.length,JSON.stringify({found,points}));
    for(const [x,y] of points) assert(found.some(([u,v,w,h])=>w>0 && h>0 && Math.hypot(x-u,y-v)<2),
      JSON.stringify({found,points}));
  };
  const drag=async (a,b,draw=false)=>{
    await mouse.move(...a);await mouse.down();
    await mouse.move(...b,{steps:5});await mouse.up();
    if (draw) {
      const events=await p.evaluate(()=>window.penProbe.splice(0));
      evidence.cells.push({from:a,to:b,events});
      assert(events.length>=2 && events.every(e=>e.cursor==="crosshair" && e.captured),
        "every captured drawing move must keep the crosshair: "+JSON.stringify(events));
    }
  };
  await click(p,"start");await slide(p,"opening");
  await click(p,"next");await slide(p,"contents");
  await p.locator(action("agenda")).first().click();await slide(p,"walk1");
  await p.evaluate(()=>document.fonts.ready);
  // A system Esc can leave fullscreen asynchronously, resizing Firefox's
  // viewport. Check dismissal first; compare exact paths only in one layout.
  await checks("first Esc with a selection dismisses handles, not the show",async()=>{
    const before=await ink.boundingBox(),full=()=>p.evaluate(()=>!!document.fullscreenElement);
    const entered=await full();
    const x=Math.round(before.x+before.width*.34), y=Math.round(before.y+before.height*.45);
    await key("w");await key("Tab");
    await drag([x,y],[x+155,y+82]);
    await mouse.click(x+80,y);await at(corners([x,y],[x+155,y+82]));
    await key("Escape");await ink.locator("circle").first().waitFor({state:"detached"});
    assert(await p.locator(".trr-show[data-tool=pen]").isVisible());
    const after=await ink.boundingBox();
    evidence.cells.push({entered,stillFullscreen:await full(),before,after});
    if (before.width===after.width && before.height===after.height) assert.equal(await paths.count(),1);
    await key("x");await key("Shift+Tab");await key("w");
    if(await full()) {
      await click(p,"options");await click(p,"fullscreen");
      await p.waitForFunction(()=>!document.fullscreenElement);
      if(await p.locator(".trr-view-options").isVisible()) await click(p,"options");
    }
    await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  });
  await p.evaluate(()=>{
    // Check the cursor on the actual capture target, not the SVG underneath it.
    window.penProbe=[];
    const stage=document.querySelector(".trr-stage");
    stage.addEventListener("pointermove",e=>{
      if(e.buttons===1) window.penProbe.push({cursor:getComputedStyle(e.target).cursor,
        captured:stage.hasPointerCapture(e.pointerId)});
    },true);
  });
  const r=await ink.boundingBox();
  const pt=(u,v)=>[Math.round(r.x+r.width*u),Math.round(r.y+r.height*v)];
  const shapes=[
    [pt(.21,.16),pt(.44,.19)], [pt(.24,.27),pt(.52,.45)],
    [pt(.27,.54),pt(.57,.54)], [pt(.3,.68),pt(.64,.76)]
  ];
  const shape=async n=>assert.equal(await p.locator("[data-shape][aria-pressed=true]").getAttribute("data-shape"),String(n));
  await checks("freehand, rectangle, line and wedge: captured crosshair, uniform ink and no automatic handles",async()=>{
    await key("w");
    for(const [i,[a,b]] of shapes.entries()) {
      if (i) await key("Tab");
      await shape(i);await drag(a,b,true);await at([]);
      assert.equal(await paths.count(),i+1);
    }
    const colors=await paths.evaluateAll(items=>items.map(el=>{
      const {stroke,fill}=getComputedStyle(el);return [stroke,fill];
    }));
    evidence.cells.push({colors});
    const red="rgb(255, 38, 0)";
    assert.deepEqual(colors,[[red,"none"],[red,"none"],[red,"none"],["none",red]]);
    await shot(p,"four-inks");
  });
  const original=await marks();
  const unchanged=async()=>assert.deepEqual(await marks(),original);
  const [a,b]=shapes[1], edge=middle(a,[b[0],a[1]]);
  await checks("edge and corner hit bands, hover feedback and a slightly moving click",async()=>{
    const offset=(n)=>plus(edge,[0,-n]);
    assert.equal(await cursor(offset(12)),"pointer");
    assert(await paths.nth(1).evaluate(el=>getComputedStyle(el).filter!=="none"));
    assert.equal(await cursor(offset(13)),"crosshair");
    assert(await paths.nth(1).evaluate(el=>getComputedStyle(el).filter==="none"));
    await drag(offset(11),plus(offset(11),[5,0]));
    await at(corners(a,b));await unchanged();
    const near=plus(a,[-15,0]);
    assert.match(await cursor(near),/resize$/);
    assert.equal(await cursor(plus(a,[-17,0])),"crosshair");
    assert.match(await cursor(near),/resize$/);
    await shot(p,"near-corner");
    const delta=[18,-24];
    await drag(near,plus(near,delta));await at(corners(plus(a,delta),b));
    await key("z");await unchanged();
    await p.touchscreen.tap(...offset(17));await at(corners(a,b));
    await mouse.click(...pt(.72,.22));await at([]);
    await p.touchscreen.tap(...offset(20));await at([]);await unchanged();
  });
  await checks("box interior: select, move with grab offset, and draw through an unselected rectangle",async()=>{
    const center=middle(a,b),delta=[-42,19];
    await mouse.click(...center);await at(corners(a,b));
    await drag(center,plus(center,delta));await at(corners(plus(a,delta),plus(b,delta)));
    await key("z");await unchanged();await at([]);
    await drag(center,plus(center,delta));assert.equal(await paths.count(),5);
    await key("z");await unchanged();
  });
  await checks("overlap prioritizes handles, then nearest edge, then interior",async()=>{
    await key("Shift+Tab");await shape(2);
    const left=plus(a,[-60,9]),right=plus([b[0],a[1]],[60,9]);
    await drag(left,right);
    await mouse.click(...plus(edge,[0,2]));await at(corners(a,b));
    await mouse.click(...plus(a,[0,9]));await at(corners(a,b));
    await mouse.click(...plus(edge,[0,8]));await at([left,right]);
    await key("z");await key("Tab");await shape(3);await unchanged();
  });
  await checks("rectangle interior stays drawable; click border, blank deselect and Esc without exiting",async()=>{
    assert.equal(await cursor(edge),"pointer");
    await mouse.click(...edge);await at(corners(a,b));await shot(p,"rectangle");
    assert.equal(await cursor(plus(edge,[8,0])),"move");
    assert.match(await cursor(a),/resize$/);
    assert.equal(await cursor(middle(a,b)),"move");
    await mouse.click(...pt(.72,.22));await at([]);await unchanged();
    await mouse.click(...edge);await at(corners(a,b));
    await key("Escape");await at([]);await unchanged();
    assert(await p.locator(".trr-show[data-tool=pen]").isVisible());
    await drag(pt(.31,.32),pt(.41,.39));assert.equal(await paths.count(),5);
    await key("z");await unchanged();
  });
  await checks("Escape rolls back an in-flight adjustment; touch selects without drawing",async()=>{
    await p.touchscreen.tap(...edge);await at(corners(a,b));
    await mouse.move(...a);await mouse.down();await mouse.move(...plus(a,[36,-23]),{steps:4});
    assert.notEqual((await marks())[1],original[1]);
    await key("Escape");await mouse.up();await at([]);await unchanged();
    assert(await p.locator(".trr-show[data-tool=pen]").isVisible());
  });
  for(const [i,label] of [[1,"rectangle"],[2,"line"],[3,"arrow"]]) {
    const [start,end]=shapes[i], center=i===1?edge:middle(start,end);
    const handles=i===1?corners(start,end):[start,end];
    const delta=[24,-16];
    const changed=async()=>{
      const state=await marks();
      assert.notEqual(state[i],original[i]);
      assert.deepEqual(state,original.map((d,j)=>j===i?state[i]:d));
    };
    await checks(label+": move body, reshape each handle, undo exactly, delete and restore",async()=>{
      await mouse.click(...center);await at(handles);
      await drag(center,plus(center,delta));
      await at(handles.map(h=>plus(h,delta)));await changed();
      await key("z");await unchanged();
      for(const [j,h] of handles.entries()) {
        await mouse.click(...center);await at(handles);
        const target=plus(h,delta);
        await drag(h,target);await changed();
        const opposite=handles[handles.length-1-j];
        await at(i===1?corners(target,opposite):[target,opposite]);
        if(i===3 && j===1) await shot(p,"arrow-tip");
        await key("z");await unchanged();
      }
      await mouse.click(...center);await at(handles);
      await key(i===2?"Backspace":"Delete");await at([]);
      assert.deepEqual(await marks(),original.filter((_,j)=>j!==i));
      await key(i===3?"Control+z":"z");await unchanged();
    });
  }
  await checks("pen-only selection, switching shapes and slides does not move or delete marks",async()=>{
    await mouse.click(...edge);await at(corners(a,b));
    await key("Tab");await shape(0);await at([]);
    await key("Shift+Tab");await shape(3);await unchanged();
    await mouse.click(...edge);await at(corners(a,b));
    await key("w");await at([]);await mouse.click(...edge);await at([]);await unchanged();
    await key("w");await mouse.click(...edge);await at(corners(a,b));
    await key("ArrowRight");await slide(p,"walk2");await at([]);assert.equal(await paths.count(),0);
    await key("ArrowLeft");await slide(p,"walk1");await at([]);await unchanged();
  });
  await checks("200%: hit test, drag in screen pixels, undo and verify after returning to 100%",async()=>{
    const field=p.locator(".trr-zoom-value");
    await field.fill("200");await key("Enter");
    const zoomed=await ink.boundingBox();assert(Math.abs(zoomed.width-2*r.width)<2);
    const project=([x,y])=>[Math.round(zoomed.x+2*(x-r.x)),Math.round(zoomed.y+2*(y-r.y))];
    const [from,to]=shapes[2].map(project),handle=plus(to,[64,-38]);
    assert.equal(await cursor(plus(middle(from,to),[0,11])),"pointer");
    assert.equal(await cursor(plus(middle(from,to),[0,14])),"crosshair");
    await mouse.click(...middle(from,to));await at([from,to]);
    assert.match(await cursor(plus(to,[15,0])),/resize$/);
    assert.equal(await cursor(plus(to,[18,0])),"crosshair");
    await drag(to,handle);await at([from,handle]);await shot(p,"zoomed-line");
    assert.notEqual((await marks())[2],original[2]);
    await key("z");await key("0");await unchanged();assert(await p.locator(".trr-map").isHidden());
    await key("x");await at([]);assert.equal(await paths.count(),0);
  });
  await checks("undo restores the last deleted shape even on a blank page",async()=>{
    await drag(...shapes[3]);
    await mouse.click(...middle(...shapes[3]));await at(shapes[3]);
    await key("Delete");assert.equal(await paths.count(),0);
    await key("Meta+z");assert.deepEqual(await marks(),[original[3]]);
    await key("z");assert.equal(await paths.count(),0);
  });
}

run(async()=>{
  const b=await browser();
  try {
    const p=await open(b,{width:1440,height:900},true);
    try {await interaction(p);}
    catch (err) {await shot(p,"failure");throw err;}
  } finally {await b.close();}
});
