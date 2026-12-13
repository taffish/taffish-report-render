// Playwright + pngjs: node tests/browser-ink.cjs EDITORIAL_REPORT.html NEW_DIRECTORY
// Run against unmodified, offline editorial main/full. No app test hooks.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {PNG} = require("pngjs");
const {browser,run,open,checks,shot,action,click,evidence,out}=require("./browser-presentation.cjs");
const page=(p,id)=>p.locator('.trr-show[data-slide="'+id+'"]:not([hidden]):not([data-loading])').waitFor();
const spot=p=>p.locator(".trr-spot");
const trail=p=>p.locator("canvas.trr-trail");
const paths=p=>p.locator(".trr-ink path");
const quiet=async p=>{
  await blank(p);
  assert.equal(await p.locator(".trr-spot.trr-pressed").count(),0);
};
const position=async (p,x,y,size)=>{
  const r=await spot(p).boundingBox();
  assert(r && Math.abs(r.width-size)<1 && Math.abs(r.height-size)<1,JSON.stringify(r));
  assert(Math.hypot(r.x+r.width/2-x,r.y+r.height/2-y)<1,JSON.stringify(r));
};
async function begin(p){
  await p.emulateMedia({reducedMotion:"no-preference"});
  await click(p,"start");await page(p,"opening");
  await click(p,"next");await page(p,"contents");
  await p.locator(action("agenda")).first().click();await page(p,"walk1");
  await p.evaluate(()=>document.fonts.ready);
}
async function arrow(p) {
  await p.keyboard.press("w");
  await p.keyboard.press("Shift+Tab");
  const {x,y,width,height}=await p.locator(".trr-stage").boundingBox();
  const start=[Math.round(x+width*.28),Math.round(y+height*.37)];
  for(const [dx,dy] of [[205,0],[-24,0],[83,92],[538,-428]]) {
    const from=dy===-428?[320,620]:start;
    const end=[from[0]+dx,from[1]+dy];
    await p.mouse.move(...from);await p.mouse.down();
    await p.mouse.move(...end,{steps:4});await p.mouse.up();
    const mark=await paths(p).last().evaluate((el,[x,y,dx,dy])=>{
      const matrix=el.getScreenCTM(), length=el.getTotalLength(), style=getComputedStyle(el);
      let distance=Infinity;
      for(let s=0;s<=length;s+=.5) {
        const point=el.getPointAtLength(s).matrixTransform(matrix);
        distance=Math.min(distance,Math.hypot(point.x-x,point.y-y));
      }
      // Project the actual SVG vertices onto the drag axis. A blunt start
      // or two independent outlines must not pass the pointed-tail contract.
      const d=Math.hypot(dx,dy),vertices=el.getAttribute("d").match(/[-+\d.e]+,[-+\d.e]+/g).map(pair=>{
        const q=new DOMPoint(...pair.split(",").map(Number)).matrixTransform(matrix);
        return [d+((q.x-x)*dx+(q.y-y)*dy)/d,((q.y-y)*dx-(q.x-x)*dy)/d];
      });
      return {distance,vertices,width:el.getBBox().width,height:el.getBBox().height,fill:style.fill,
              stroke:style.stroke,closed:el.getAttribute("d").endsWith(" Z")};
    },[...end,dx,dy]);
    evidence.cells.push({arrow:[dx,dy],mark});
    assert(mark.closed && mark.distance<1);
    assert.equal(mark.fill,"rgb(255, 38, 0)");
    assert.equal(mark.stroke,"none");
    const v=mark.vertices,d=Math.hypot(dx,dy);
    assert.equal(v.length,8);assert(Math.hypot(...v[0])<.1);
    assert(Math.hypot(v[4][0]-d,v[4][1])<.1);
    for(const i of [3,5,6])assert(Math.abs(v[2][0]-v[i][0])<.1);
    assert(v[2][0]>d*.6 && v[2][1]>v[1][1] && v[1][1]>0 && v[1][1]<1.6);
    assert(Math.abs(v[3][1]-2*v[2][1])<.1);
    for(const i of [1,2,3])assert(Math.abs(v[i][1]+v[8-i][1])<.1);
    if(dx===538){
      assert(Math.abs(v[2][0]-625)<1 && Math.abs(v[3][1]-46)<1);
      await shot(p,"reference-arrow");
    }
    if(dx===-24) assert(mark.height>6 && mark.height<16 && mark.width<25);
  }
  await p.keyboard.press("w");
  assert.equal(await paths(p).count(),4);
  for(let n=0;n<3;n++)await p.keyboard.press("z");
  assert.equal(await paths(p).count(),1);
}
// Read a small crop on its own canvas. Do not change the renderer's GPU
// context, assume a DPR, or include the separate DOM pointer in the sample.
async function camera(p) {
  return trail(p).evaluateHandle(source=>{
    const tile=document.createElement("canvas");
    tile.width=5; tile.height=29;
    const ctx=tile.getContext("2d",{willReadFrequently:true});
    function profile(x,y) {
      ctx.clearRect(0,0,5,29);
      const box=source.getBoundingClientRect();
      if (source.width && source.height && box.width && box.height) {
        const sx=source.width/box.width, sy=source.height/box.height;
        ctx.drawImage(source,(x-2-box.x)*sx,(y-14-box.y)*sy,5*sx,29*sy,0,0,5,29);
      }
      const data=ctx.getImageData(0,0,5,29).data;
      let energy=0, red=0, core=0, halo=0;
      for(let i=0;i<data.length;i+=4) {
        const r=data[i],g=data[i+1],b=data[i+2],a=data[i+3]/255;
        const distance=Math.abs(Math.floor(i/20)-14);
        energy+=a/5;
        if (a>.45 && r>=180 && r-Math.max(g,b)>75) red+=.2;
        if (distance<=2 && r>185) core=Math.max(core,g*a);
        if (distance>=5 && r-g>55 && a<.85) halo=Math.max(halo,a);
      }
      return {energy:+energy.toFixed(2),red:+red.toFixed(1),core:Math.round(core),halo:+halo.toFixed(2)};
    }
    return profile;
  });
}
async function blank(p) {
  const empty=await trail(p).evaluate(source=>{
    if(!source.width || !source.height) return true;
    const copy=document.createElement("canvas");
    copy.width=source.width;copy.height=source.height;
    const ctx=copy.getContext("2d");
    ctx.drawImage(source,0,0);
    const data=ctx.getImageData(0,0,copy.width,copy.height).data;
    return !new Uint32Array(data.buffer).some(Boolean);
  });
  assert(empty,"stray laser pixels after cleanup");
}
async function read(probe,...points) {
  return probe.evaluate(async (profile,points)=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    return points.map(([x,y])=>profile(x,y).energy);
  },points);
}
// Timestamp the actual final movement in-page, not the host command or
// screenshot completion. Compare the same cross-section during and after a
// press, including a pause longer than the lifetime of every sample.
async function observe(probe,endX,x,y) {
  return probe.evaluateHandle((profile,[endX,x,y])=>{
    const frames=[];
    const done=new Promise(resolve=>{
      const timeout=setTimeout(()=>{window.removeEventListener("pointermove",start);resolve(frames)},5500);
      function start(e) {
        if(Math.abs(e.clientX-endX)>2) return;
        window.removeEventListener("pointermove",start);
        // Each segment stays bright for 300 ms and ages out by 1.8 s.
        // The last sample checks cleanup, not just an imperceptible fade.
        const origin=performance.now(), times=[80,260,900,1500,2000];
        const canvas=document.querySelector("canvas.trr-trail");
        let clearedAt;
        function sample() {
          const ms=Math.round(performance.now()-origin);
          if (frames.length && !canvas.width && clearedAt===undefined) clearedAt=ms;
          if (ms>=times[0]) {
            frames.push({ms,clearedAt,held:!!document.querySelector(".trr-spot.trr-pressed"),...profile(x,y)});
            times.shift();
          }
          if (times.length) requestAnimationFrame(sample);
          else { clearTimeout(timeout);resolve(frames) }
        }
        requestAnimationFrame(sample);
      }
      window.addEventListener("pointermove",start);
    });
    return {done};
  },[endX,x,y]);
}
async function history(observer,input,held=false) {
  const frames=await observer.evaluate(o=>o.done);
  await observer.dispose();
  evidence.cells.push({input,frames});
  assert.equal(frames.length,5,"missing drag or age samples: "+input);
  const [lit,bright,mid,late,end]=frames;
  assert.equal(mid.held,held);assert.equal(end.held,held);
  assert(lit.red>=2 && lit.core>65 && lit.halo>.02,"red beam, bright core and translucent red halo");
  assert(lit.energy>=4 && bright.energy>=lit.energy*.78,"early high visibility");
  assert(mid.energy>=lit.energy*.3 && mid.energy<=lit.energy*.96,"still legible but aging at 0.9 s");
  assert(late.energy>0 && late.energy<mid.energy*.65,"visible residue before expiry");
  assert.equal(end.energy,0,"no residual or revived pixels after lifetime");
  assert(end.clearedAt>=1700 && end.clearedAt<=2000,"last segment must expire near 1.8 s: "+end.clearedAt);
  return frames;
}
// Compare real composited pixels inside the slide, clear of both endpoint
// spots. This also catches a correctly painted but invisible canvas.
async function coverage(p) {
  const capture=async name=>{
    await shot(p,name);
    return PNG.sync.read(fs.readFileSync(path.join(out,name+".png")));
  };
  await p.mouse.move(300,520);await position(p,300,520,22);
  const before=await capture("laser-before");
  await p.mouse.down();await p.mouse.move(1140,520,{steps:10});
  // The DOM spot moves immediately; the canvas is painted on the next
  // frame. Do not compare a stale WebKit frame with the final pointer.
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const after=await capture("arrow-and-laser");
  await p.mouse.up();
  let visible=0, gap=0, maxGap=0;
  const contrast=({data:d},i)=>d[i]-Math.max(d[i+1],d[i+2]);
  for(let x=345;x<1095;x++) {
    let red=0;
    for(let y=512;y<=528;y++) {
      const i=(after.width*y+x)*4;
      if(contrast(after,i)>=75 && contrast(after,i)-contrast(before,i)>=55) red++;
    }
    if(red>=2) {visible++;gap=0}
    else maxGap=Math.max(maxGap,++gap);
  }
  evidence.cells.push({sweep:{width:after.width,drag:840,span:750,visible,maxGap}});
  assert(visible>=700 && maxGap<=12,"long strokes must stay visibly red across the slide");
  await p.keyboard.press("q");await quiet(p);await p.keyboard.press("q");
}
async function slowCurve(p) {
  // Local brightness peaks along a shallow curve expose double-painted
  // joins. Integrate alpha by column so slight curvature does not bias a
  // single center pixel. Ignore the nearly transparent end of the fade.
  await p.mouse.move(375,460);await p.mouse.down();
  for(let i=1;i<=14;i++){
    await p.mouse.move(375+i*48,Math.round(460+43*Math.sin(i*Math.PI/7)));
    await p.waitForTimeout(41);
  }
  await p.mouse.up();await p.waitForTimeout(850);
  const joins=await trail(p).evaluate(source=>{
    const tile=document.createElement("canvas");
    tile.width=612;tile.height=120;
    const ctx=tile.getContext("2d"),box=source.getBoundingClientRect();
    const sx=source.width/box.width,sy=source.height/box.height;
    ctx.drawImage(source,(405-box.x)*sx,(400-box.y)*sy,612*sx,120*sy,0,0,612,120);
    const data=ctx.getImageData(0,0,612,120).data;
    const alpha=Array.from({length:612},(_,x)=>{
      let sum=0;
      for(let y=0;y<120;y++) sum+=data[4*(y*612+x)+3]/255;
      return sum;
    });
    let spikes=0,max=0,min=1;
    for(let i=10;i<602;i++){
      const base=(alpha[i-10]+alpha[i+10])/2;
      if (base<1) continue;
      const ratio=alpha[i]/base;
      if(ratio>1.4) spikes++;
      max=Math.max(max,ratio);
      min=Math.min(min,ratio);
    }
    const mean=i=>alpha.slice(i,i+60).reduce((s,v)=>s+v,0)/60;
    return {spikes,max,min,older:mean(0),fresher:mean(552)};
  });
  evidence.cells.push({joins});
  await shot(p,"laser-curve-fading");
  assert(joins.older<.8*joins.fresher && joins.fresher>2,"earlier samples should fade first");
  assert(joins.spikes<=3,"repeated bright spots where fading arcs meet");
}
async function pausedTurn(p,probe) {
  // A sparse move after a pause starts at the old tip. The previous
  // segment must keep its age and geometry, not bend into the new motion.
  await p.mouse.move(400,395);await p.mouse.down();
  await p.mouse.move(800,395);
  await p.waitForTimeout(850);
  const [before]=await read(probe,[745,395]);
  await p.mouse.move(800,595);
  const [old,fresh,off]=await read(probe,[745,395],[800,480],[750,445]);
  await p.mouse.up();
  evidence.cells.push({turn:{before,old,fresh,off}});
  await shot(p,"laser-paused-turn");
  assert(before>2 && old>before*.6 && old<=before*1.13,"old line must not jump, vanish or relight");
  assert(fresh>3 && off===0,"corner cut or shifted after pause");
}
// Sample in CSS pixels, rotated into each endpoint's outward tangent.
// Ignore the DOM cursor: the deposited light itself needs a rounded cap.
async function capPixels(p,points,origin=0) {
  return trail(p).evaluate(async (source,{points,origin})=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const box=source.getBoundingClientRect(),sx=source.width/box.width,sy=source.height/box.height;
    const tile=document.createElement("canvas");
    tile.width=tile.height=32;
    const ctx=tile.getContext("2d",{willReadFrequently:true});
    function tip([x,y],[u,v]) {
      ctx.clearRect(0,0,32,32);
      if (source.width && source.height && sx && sy) ctx.drawImage(source,(x-16-box.x)*sx,(y-16-box.y)*sy,32*sx,32*sy,0,0,32,32);
      const data=ctx.getImageData(0,0,32,32).data;
      const length=Math.hypot(x-u,y-v),dx=(x-u)/length,dy=(y-v)/length;
      let inside=0,innerCore=0,body=0,core=0,halo=0,corner=0,face=0;
      for(let i=0;i<1024;i++){
        const px=i%32-15.5,py=Math.floor(i/32)-15.5;
        const out=px*dx+py*dy,across=Math.abs(py*dx-px*dy),a=data[i*4+3]/255;
        if(out>=-5 && out< -3) {
          inside+=a;
          if(across<=1) innerCore=Math.max(innerCore,data[i*4+1]*a);
        }
        if(out>0 && out<=2) {
          body+=a;
          if(across<=1) core=Math.max(core,data[i*4+1]*a);
        }
        if(out>4 && out<=8) halo+=a;
        if(out>1.9 && out<=3.9) {
          if(across<=1) face+=a;
          if(across>2.9 && across<=3.9) corner+=a;
        }
      }
      const round=n=>+n.toFixed(3);
      return {inside:round(inside),innerCore:Math.round(innerCore),body:round(body),core:Math.round(core),
        halo:round(halo),face:round(face),corner:round(corner)};
    }
    const read=()=>({held:!!document.querySelector(".trr-spot.trr-pressed"),
      first:tip(points[0],points[1]),last:tip(points.at(-1),points.at(-2))});
    if (!origin) return read();
    // Observe the transition itself: a single host-timed screenshot can
    // miss the interval between two expirations on a busy compositor.
    const observations=[];
    let aged;
    while (performance.now()-origin<3000) {
      await new Promise(resolve=>requestAnimationFrame(resolve));
      const ms=Math.round(performance.now()-origin);
      if (ms<1500) continue;
      const frame=read(),a=frame.first.inside+frame.first.body,b=frame.last.body;
      observations.push([ms,a,b]);
      if (!a && b && !aged) aged={...frame,ms};
      if (!a && !b) break;
    }
    return {...aged,observations};
  },{points,origin});
}
async function caps(p) {
  const samples={};
  const stroke=async (name,points,delay=0,measureAge=false)=>{
    await p.keyboard.press("q");
    await p.mouse.move(...points[0]);await p.mouse.down();
    let first;
    for(const point of points.slice(1)){
      if (first && delay) await p.waitForTimeout(delay);
      await p.mouse.move(...point);
      if (!first) first=await p.evaluate(()=>performance.now());
    }
    if(name==="short"){
      await p.waitForTimeout(360);
      samples.held=await capPixels(p,points);
    }
    await p.mouse.up();
    // Move the spot off the stroke. Wait past 300 ms: a whole bright run
    // can have round caps while the same run split by age has flat ends.
    await p.mouse.move(865,635);
    await p.waitForTimeout(390);
    // Use a separate real stroke for timing. A concurrent PNG export can
    // prevent Firefox from presenting frames during the entire transition.
    if (measureAge) {
      samples.timedLine=await capPixels(p,points);
      samples.aged=await capPixels(p,points,first);
    } else {
      samples[name]=await capPixels(p,points);
      await shot(p,"laser-caps-"+name);
    }
    await p.keyboard.press("q");await quiet(p);
  };
  await stroke("short",[[125,420],[155,420]]);
  const line=Array.from({length:10},(_,i)=>[145+i*118,350]);
  await stroke("line",line,41);
  await stroke("line",line,41,true);
  await stroke("ellipse",Array.from({length:23},(_,i)=>{
    const a=.38+(2*Math.PI-.76)*i/22;
    return [Math.round(168+96*Math.cos(a)),Math.round(468+124*Math.sin(a))];
  }));
  evidence.cells.push({caps:samples});
  for(const name of ["held","short","line","timedLine","ellipse"]){
    const sample=samples[name];
    assert.equal(sample.held,name==="held");
    for(const end of ["first","last"]){
      // Compare the same age on the same end. The leading edge of an
      // older line and its glow have already dimmed on a slow host.
      const {inside,innerCore,body,core,halo,face,corner}=sample[end];
      assert(inside>2 && body>inside*.45 && core>innerCore*.18 && halo>inside*.025,
        name+" "+end+": flat cut in the beam, bright core or glow");
      assert(face>corner*1.15,name+" "+end+": expected a rounded cap, not a square");
    }
  }
  assert(samples.aged.first && samples.aged.ms>1600 && samples.aged.ms<=2000,
    "expected older endpoint to disappear alone near 1.8 s: "+samples.aged.ms);
  assert.equal(samples.aged.observations.at(-1)[2],0,"newer endpoint must also expire");
  assert.equal(samples.aged.first.inside+samples.aged.first.body,0);
  assert(samples.aged.last.body>0 && samples.aged.last.body<samples.timedLine.last.body,
    "old tail must expire before the newer cap");
}
async function laser(p) {
  await p.keyboard.press("q");
  await coverage(p);
  const probe=await camera(p);
  await quiet(p);
  const sweep=async held=>{
    await p.mouse.move(300,520);
    await p.mouse.down();await position(p,300,520,28);
    const observer=await observe(probe,1140,1100,520);
    await p.mouse.move(1140,520,{steps:10});
    if (!held) await p.mouse.up();
    await position(p,1140,520,held?28:22);
    const frames=await history(observer,held?"held":"released",held);
    await blank(p);
    return frames;
  };
  const released=await sweep(false), held=await sweep(true);
  for(let i=0;i<held.length;i++) {
    assert(Math.abs(held[i].energy-released[i].energy)<held[0].energy*.16,
      "button release must not change the lifetime of existing pixels");
  }
  // Continue the same held press after all its samples expired. Resuming
  // must not resurrect the previous run or strand the pointer.
  await p.mouse.move(1140,400,{steps:4});
  await p.mouse.move(890,400,{steps:3});
  const resumed=await read(probe,[940,400],[1080,520]);
  evidence.cells.push({resumed});
  assert(resumed[0]>3 && resumed[1]===0);
  await p.mouse.up();
  assert.equal(await paths(p).count(),1);
  await p.keyboard.press("x");assert.equal(await paths(p).count(),0);
  // Stagger two short flicks. Older pixels must not get a new timestamp
  // when the second flick starts; the gap between them stays clear.
  for(const x of [370,710]) {
    await p.mouse.move(x,470);await p.mouse.down();
    await p.mouse.move(x+120,470);await p.mouse.up();
    if (x===370) await p.waitForTimeout(1050);
  }
  const pairs=[[430,470],[770,470],[600,470]];
  const both=await read(probe,...pairs);
  await p.waitForTimeout(950);
  const newer=await read(probe,...pairs);
  evidence.cells.push({both,newer});
  assert(both[0]>0 && both[0]<both[1]*.93 && both[1]>3 && both[2]===0);
  assert(newer[0]===0 && newer[1]>0 && newer[2]===0);
  await p.keyboard.press("q");await quiet(p);await p.keyboard.press("q");
  await slowCurve(p);
  await p.keyboard.press("q");await quiet(p);await p.keyboard.press("q");
  await pausedTurn(p,probe);
  await p.keyboard.press("q");await quiet(p);await p.keyboard.press("q");
  await probe.dispose();
}
async function interruptions(p) {
  const probe=await camera(p);
  const drag=async()=>{
    await p.mouse.move(500,400);await p.mouse.down();
    await p.mouse.move(680,410,{steps:3});
    assert((await read(probe,[630,407]))[0]>3,"visible drag before interruption");
  };
  await drag();await p.keyboard.press("ArrowRight");await page(p,"walk2");
  await quiet(p);await p.mouse.up();
  await drag();await p.keyboard.press("+");
  await p.locator(".trr-map").waitFor();
  await quiet(p);await p.mouse.up();
  const scroll=()=>p.locator(".trr-stage").evaluate(el=>[el.scrollLeft,el.scrollTop]);
  const before=await scroll();
  await drag();await p.mouse.up();
  assert.deepEqual(await scroll(),before,"laser drag must not pan");
  await p.keyboard.press("w");await quiet(p);
  assert(await spot(p).isHidden());
  await p.keyboard.press("l");
  // Use the real mouse pointer ID (different across engines), then emulate
  // a burst and OS cancellation without relying on host input frequency.
  await p.evaluate(()=>document.querySelector(".trr-stage").addEventListener("pointerdown",
    e=>{window.inkPointer=e.pointerId;},{once:true}));
  await drag();
  await p.evaluate(()=>{
    const el=document.querySelector(".trr-stage");
    window.sendInk=(type,x)=>el.dispatchEvent(new PointerEvent(type,{
      bubbles:true,pointerId:window.inkPointer,isPrimary:true,clientX:x,clientY:410,buttons:1}));
    for(let i=0;i<240;i++) window.sendInk("pointermove",680+i);
  });
  const burst=await read(probe,[520,401],[790,410],[911,410]);
  evidence.cells.push({burst});
  assert(burst.every(value=>value>2));
  await p.evaluate(async()=>{
    window.sendInk("pointermove",920);
    window.sendInk("pointercancel",920);
    delete window.sendInk;
    await new Promise(resolve=>requestAnimationFrame(resolve));
  });
  await quiet(p);await p.mouse.up();
  // A release inferred before pointerup must not clear the entire trail
  // or draw to a synthetic (0,0) capture-loss position.
  for(const type of ["pointermove","lostpointercapture"]) {
    await drag();
    await p.evaluate(type=>{
      const stage=document.querySelector(".trr-stage");
      stage.dispatchEvent(new PointerEvent(type,{bubbles:true,isPrimary:true,pointerId:window.inkPointer,buttons:0}));
    },type);
    const [held,phantom]=await read(probe,[640,408],[340,205]);
    assert(held>3 && phantom===0,type);
    assert.equal(await p.locator(".trr-spot.trr-pressed").count(),0);
    await p.mouse.up();
    await p.keyboard.press("q");await quiet(p);await p.keyboard.press("q");
  }
  await drag();await p.evaluate(()=>window.dispatchEvent(new Event("blur")));
  await quiet(p);await p.mouse.up();
  await p.emulateMedia({reducedMotion:"reduce"});
  await p.waitForFunction(()=>matchMedia("(prefers-reduced-motion:reduce)").matches);
  await p.mouse.move(455,400);await p.mouse.down();await p.mouse.move(575,410,{steps:5});
  await position(p,575,410,28);
  await blank(p);
  assert.equal(await spot(p).evaluate(el=>getComputedStyle(el,"::after").display),"none");
  await p.mouse.up();await p.emulateMedia({reducedMotion:"no-preference"});
  await p.waitForFunction(()=>!matchMedia("(prefers-reduced-motion:reduce)").matches);
  await drag();await p.mouse.up();
  await click(p,"close");await quiet(p);assert(await spot(p).isHidden());
  await click(p,"start");await page(p,"opening");
  assert(await spot(p).isHidden());await quiet(p);
  await probe.dispose();
}
async function touch(p) {
  await p.locator("[data-lang-toggle=en]").click();
  await begin(p);await p.locator(action("laser")).tap();
  const {x,y,width,height}=await p.locator(".trr-stage").boundingBox();
  const session=await p.context().newCDPSession(p);
  const move=async (type,X)=>session.send("Input.dispatchTouchEvent",{type,touchPoints:type==="touchEnd"?[]:
    [{x:Math.round(x+width*X),y:Math.round(y+height*(.32+X*.2)),id:1}]});
  await move("touchStart",.2);
  await p.locator(".trr-spot.trr-pressed").waitFor();
  const probe=await camera(p);
  const observer=await observe(probe,Math.round(x+width*.7),Math.round(x+width*.63),
    Math.round(y+height*(.32+.63*.2)));
  for(const X of [.3,.4,.5,.6,.7]) await move("touchMove",X);
  await move("touchEnd");
  await shot(p,"touch-trail");
  await history(observer,"touch");
  await probe.dispose();
  await quiet(p);assert.equal(await paths(p).count(),0);
  await page(p,"walk1");
  await session.detach();
}
run(async()=>{
  const b=await browser();
  try {
    // Headless Firefox uses a fixed 1366×768 native fullscreen surface.
    const p=await open(b,evidence.engine==="firefox"?{width:1366,height:768}:undefined);
    try {
      await begin(p);
      await checks("laser caps: held/released short stroke, fading line and open ellipse",()=>caps(p));
      await checks("pointed orange-red wedge: short, diagonal, exact endpoints and reference proportions",()=>arrow(p));
      await checks("laser: projected contrast, glow, held/released decay, paused resume, separate flicks",()=>laser(p));
      await checks("clear on page, tool, zoom, blur, exit; no pan; reduced motion",()=>interruptions(p));
    } catch(err){await shot(p,"failure");throw err}
    finally {await p.context().close()}
    if(evidence.engine==="chromium"){
      const small=await open(b,{width:390,height:844},true);
      try {await checks("touch drag (CDP emulation) over English compact slide",()=>touch(small))}
      catch(err){await shot(small,"touch-failure");throw err}
      finally {await small.context().close()}
    }
  } finally {await b.close()}
});
