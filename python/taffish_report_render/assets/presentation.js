/* Offline, declarative slide reader. Only injected for a resolved set of decks. */
(() => {
  "use strict";
  const root = document.documentElement;
  const node = (tag, cls, content) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (content != null) el.textContent = content;
    return el;
  };
  const box = (cls, content) => node("div", cls, content);
  const zh = () => root.dataset.lang === "zh";
  const t = (cn, en) => zh() ? cn : en;
  const local = (value, fallback = "") => {
    if (!value || typeof value !== "object") return String(value ?? fallback);
    return value[root.dataset.lang] ?? value.en ?? value.zh ?? Object.values(value)[0] ?? fallback;
  };
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const asset = src => src && (window.trrAsset ? window.trrAsset(src) : src);
  const $id = id => document.getElementById(id);
  const button = (action, label, fn, cls = "") => {
    const b = node("button", cls, label);
    b.type = "button";
    b.dataset.trrAction = action;
    b.addEventListener("click", fn);
    return b;
  };
  const name = (control, label) => control.setAttribute("aria-label", label);
  const pressed = (control, value) => control.setAttribute("aria-pressed", String(value));
  const focus = el => el?.focus({preventScroll:true});
  const image = (src, alt) => {
    const img = node("img");
    img.src = asset(src);
    img.alt = alt;
    img.draggable = false;
    return img;
  };
  // Line icons are local geometry, independent of icon fonts and the report assets.
  function glyph(path) {
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    for(const [k,v] of Object.entries({viewBox:"0 0 24 24",width:17,height:17,
        stroke:"currentColor",fill:"none","stroke-width":1.8,"stroke-linejoin":"round",
        "stroke-linecap":"round","aria-hidden":"true"})) svg.setAttribute(k,v);
    const line=document.createElementNS(svg.namespaceURI,"path");
    line.setAttribute("d",path);
    svg.append(line);
    return svg;
  }

  function setup() {
    const payload = $id("trr-presentation-data");
    if (!payload || location.hash.startsWith("#taffish-subreport=")) return;
    const data = JSON.parse(payload.textContent);
    if (!data.decks?.length) return;
    const editorial = root.dataset.preset === "editorial";
    const shell = document.querySelector(".report-shell");
    const sidebar = document.querySelector(".section-nav");
    const toc = JSON.parse($id("report-toc-data").textContent).nodes;
    const nodes = new Map(toc.map(n => [n.id, n]));
    const pages = new Map(data.slides.map(s => [s.id, s]));
    const compact = matchMedia("(max-width: 840px), (max-height: 600px)");
    const languageGroup = document.querySelector(".language-switch");
    const controls = box("trr-launch");
    const quick = box("trr-quick");
    const show = box("trr-show");
    show.hidden = true;
    show.tabIndex = -1;
    show.setAttribute("role", "dialog");
    show.setAttribute("aria-modal", "true");
    const header = node("header","trr-header"), chapters = node("nav","trr-chapters");
    const stage = box("trr-stage"), footer = node("footer","trr-footer");
    const picker = node("aside","trr-picker"), laser = box("trr-spot"), notice = box("trr-notice");
    const trail = node("canvas","trr-trail");
    trail.width=0;
    trail.setAttribute("aria-hidden","true");
    laser.setAttribute("aria-hidden","true");
    picker.hidden = laser.hidden = notice.hidden = true;
    notice.setAttribute("role","status");
    show.append(header, chapters, stage, footer, picker, trail, laser, notice);
    const shelf = editorial && document.querySelector(".trr-reader-shelf");
    if (shelf) shelf.append(controls);
    else sidebar.before(controls);
    document.body.append(show, quick);
    let deck = data.decks.find(d => d.id === data.default_deck) || data.decks[0];
    let current = null, pending = null, entry = null, suspended = false;
    let history = [], groups = [], lastPoint = null, tools, pageNumber, backButton, prevButton, nextButton;
    let navKeyboard = false, lastWheel = -Infinity, restoreAbort, noticeTimer;
    let tool = "", shape = 0, zoom = 1;
    let reverseWheel = false;
    let fullscreenReported = false, fullscreenPending = false;
    // A single Esc can produce a keyboard event and a native exit, in either
    // order. Only pair opposite signals; two distinct keydowns must both work.
    let browserExitUntil = -Infinity, layerEscUntil = -Infinity, escReleased = false;
    const notes = new Map();
    const pageIndex = id => deck.slides.indexOf(id);
    const anchor = slide => slide.reader_component || slide.reader_section;
    const chapterId = id => nodes.get(id)?.ancestors?.[0] || id;
    const slideName = slide => local(slide.title) || local(nodes.get(slide.reader_section)?.title) ||
      ({agenda:t("目录","Contents"),end:t("结束","End")})[slide.kind] || local(data.project.title);
    const component = id => data.components[id] || {};
    const source = (slide, index) => local(slide.figures?.[index]?.images || component(slide.components?.[index]).images);
    const shorthand = group => local(pages.get(group.slides[0])?.chapter_label) ||
      local(nodes.get(group.id)?.title) || group.id;
    const choice = (items, selected, label, change) => {
      const select = node("select");
      name(select, label);
      for (const [key, value] of items) select.add(new Option(value, key));
      select.value = selected;
      select.addEventListener("change", () => change(select.value));
      return select;
    };
    function message(text) {
      clearTimeout(noticeTimer);
      notice.textContent = text;
      notice.hidden = false;
      noticeTimer = setTimeout(() => { notice.hidden = true; }, 3200);
    }
    function selector() {
      const s = choice(data.decks.map(d => [d.id, local(d.title,d.id)]), deck.id, t("放映方案","Deck"), id => {
        if (id === deck.id) return;
        const selected = data.decks.find(d => d.id === id);
        if (!show.hidden) select(selected.slides[0], "deck", selected);
        else {
          if (suspended) endSession();
          deck = selected;
          launchers();
        }
      });
      s.dataset.trrDeck = "";
      return s;
    }
    // The floating shortcut only replaces controls that have scrolled out of view.
    const launcherObserver = new IntersectionObserver(entries=>{
      for (const item of entries) {
        if (controls.contains(item.target)) {
          quick.hidden = !show.hidden || item.isIntersecting || item.boundingClientRect.bottom > 0;
        }
      }
    });
    function launchers() {
      launcherObserver.disconnect();
      controls.replaceChildren();
      name(show,t("放映","Presentation"));
      if (data.decks.length > 1) controls.append(selector());
      controls.append(button("start", t("从头放映","Play from start"), e => open(e.currentTarget,false)),
                      button("here", t("从此处放映","Play from here"), e => open(e.currentTarget,true),"trr-primary"));
      if(editorial) {
        for (const b of controls.querySelectorAll("button")) {
          const first=b.dataset.trrAction==="start";
          b.title=b.textContent;
          name(b,b.title);
          b.setAttribute("aria-haspopup","dialog");
          b.replaceChildren(glyph(first?"M4 4v16 M9 5v14l11-7Z":"M5 5h14v10H5z M12 15v4 M9 19h6 M10 8l4 2-4 2z"),
            node("span","",first?t("从头","Start"):t("此处","Current")));
        }
      }
      const resume = () => button("resume", editorial ?
        t("返回放映","Resume presentation")+" · "+(pageIndex(current.slide.id)+1)+" / "+deck.slides.length :
        t("继续放映","Resume show"), () => resumeShow(),"trr-primary");
      if (suspended) controls.append(resume());
      quick.replaceChildren(suspended ? resume() :
        button("quick",t("▶ 从此处放映","▶ Present here"),e=>open(e.currentTarget,true)));
      const origin=controls.querySelector(suspended?'[data-trr-action="resume"]':'[data-trr-action="here"]');
      quick.hidden = !show.hidden || origin.getBoundingClientRect().bottom > 0;
      launcherObserver.observe(origin);
    }

    // TOC highlighting is lossy. Use real body nodes, including entries hidden from the TOC.
    function rememberPoint(e) {
      if (!show.hidden || !shell.contains(e.target)) return;
      if (!e.target.closest(".report-main")) return;
      lastPoint = e.target.closest("[id]")?.id;
    }
    shell.addEventListener("focusin", rememberPoint);
    shell.addEventListener("pointerdown", rememberPoint);
    window.addEventListener("scroll",()=>{if(show.hidden) lastPoint=null;},{passive:true});
    function position() {
      const inset=editorial ? window.TrrReader?.offset?.() || 0 : 0;
      const mark = Math.max(inset+28,Math.min(180, innerHeight * .28));
      const visible = [];
      for (const n of toc) {
        const el = $id(n.id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.top >= innerHeight || r.bottom <= inset || !r.width) continue;
        const area = (Math.min(innerHeight,r.bottom) - Math.max(inset,r.top)) *
          Math.max(0,Math.min(innerWidth,r.right)-Math.max(0,r.left));
        const score = [n.id === lastPoint, n.kind === "component" && r.top <= mark && r.bottom > mark,
          n.kind === "component", area, -n.body_order].map(Number);
        visible.push({n, el, top:r.top, score});
      }
      visible.sort((a,b) => {
        for (let i=0;i<a.score.length;i++) if (a.score[i]!==b.score[i]) return b.score[i]-a.score[i];
        return 0;
      });
      const active = visible[0];
      const fallback = {id:deck.slides[0], active};
      if (scrollY < 4 || !active || $id("top").getBoundingClientRect().bottom > mark) return fallback;
      const n = active.n;
      const direct = deck.entries?.[n.id] || deck.slides.find(id => {
        const s = pages.get(id);
        return s.reader_component === n.id || s.components?.includes(n.id);
      });
      if (direct) return {id:direct,active};
      for (const owner of [n.id,...n.ancestors.slice().reverse()]) {
        const found = deck.slides.find(id => {
          const section = pages.get(id).reader_section;
          return section === owner || nodes.get(section)?.ancestors?.includes(owner);
        });
        if (found) return {id:found,active};
      }
      return {...fallback, unmatched:true};
    }
    function active(value) {
      stopReveal();
      show.hidden = !value;
      fullscreenReported = false;
      browserExitUntil = -Infinity;
      layerEscUntil = -Infinity;
      escReleased = false;
      shell.inert = quick.inert = value;
      quick.hidden = value;
      root.dataset.presenting = String(value);
      window.dispatchEvent(new CustomEvent("trr-presenting",{detail:value}));
      // Stay in the launch/resume gesture. Never replace someone else's fullscreen.
      if (value && editorial && !document.fullscreenElement) switchFullscreen(true);
    }
    function open(trigger, fromHere) {
      restoreAbort?.abort();
      const pos = position();
      if (suspended) endSession();
      const id = fromHere ? pos.id : deck.slides[0];
      entry = {trigger, id, deck:deck.id, y:scrollY, active:scrollY<4?null:pos.active};
      active(true);
      focus(show);
      renderControls();
      select(id);
      if (fromHere && pos.unmatched) message(t("当前章节无对应页，已从头开始","No matching slide. Starting at the beginning."));
    }
    function endSession() {
      suspended = false;
      entry = current = null;
      tool = "";
      notes.clear();
      selectedMark=null;
      history = [];
    }
    function restore(target, top, origin) {
      restoreAbort?.abort();
      restoreAbort = new AbortController();
      const signal = restoreAbort.signal;
      for (const type of ["wheel","touchstart","pointerdown","keydown"]) {
        window.addEventListener(type, () => restoreAbort.abort(), {once:true,passive:true,signal});
      }
      const original = origin;
      const adjust = () => {
        if (signal.aborted || !show.hidden) return;
        const y = target ? scrollY + target.getBoundingClientRect().top - top : original.y;
        if (Math.abs(scrollY-y) > 1) window.scrollTo({top:y, behavior:"instant"});
      };
      adjust();
      requestAnimationFrame(() => requestAnimationFrame(adjust));
      setTimeout(() => { adjust(); if(!signal.aborted) restoreAbort.abort(); }, 280);
    }
    function leave(inspect = false, sourceId) {
      if (show.hidden) return;
      finish();
      selectedMark=null;
      const slide = current?.slide, original = entry;
      const target = slide && $id(sourceId || anchor(slide));
      const same = !target || (!inspect && original.id===slide.id && original.deck===deck.id);
      cancelPending();
      current?.dispose();
      stage.replaceChildren();
      hideMap();
      clearTimeout(noticeTimer);
      if(!picker.hidden) togglePicker(false);
      clearLaser();
      laser.hidden = notice.hidden = map.hidden = true;
      if (document.fullscreenElement === show) switchFullscreen();
      active(false);
      if (inspect && current) {
        suspended = true;
        current = {slide}; // No retained DOM, listeners or model payloads during inspection.
      }
      else endSession();
      launchers();
      if (same) {
        const opener = original.trigger?.dataset.trrAction;
        const replacement = opener==="quick" && !quick.hidden ? quick.querySelector("button") :
          controls.querySelector('[data-trr-action="'+opener+'"]') || controls.querySelector("button");
        focus(replacement);
        restore(original.active?.el, original.active?.top, original);
      } else {
        if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
        focus(target);
        restore(target, 24 + (editorial ? window.TrrReader?.offset?.() || 0 : 0), original);
      }
      // A long report can span hundreds of screens. Soften only the return
      // target, never composite the entire document or delay focus/scroll.
      const landing = same ? original.active?.el || $id("top") : target;
      if (slide) reveal(landing?.querySelector(":scope > .section-head") || landing, .90);
    }
    function resumeShow() {
      const id = current.slide.id;
      restoreAbort?.abort();
      current = null;
      suspended = false;
      active(true);
      focus(show);
      renderControls();
      select(id);
    }

    function collectGroups() {
      groups = [];
      for (const id of deck.slides) {
        if (editorial && pages.get(id).front_matter) continue;
        const section = pages.get(id).reader_section;
        if (!section) continue;
        const key = chapterId(section);
        let group = groups.find(g => g.id === key);
        if (!group) groups.push(group = {id:key, slides:[]});
        group.slides.push(id);
      }
    }
    async function switchFullscreen(automatic=false) {
      if (fullscreenPending) return;
      fullscreenPending = true;
      try {
        if (document.fullscreenElement === show) {
          // The fullscreen button deliberately keeps the windowed show open.
          fullscreenReported = false;
          await document.exitFullscreen();
          return;
        }
        await show.requestFullscreen();
        // The entry promise precedes the queued change event. A user can
        // return to the reader before it settles; don't strand a hidden show.
        if (document.fullscreenElement !== show) return;
        if (show.hidden) await document.exitFullscreen();
        else {
          fullscreenReported = true;
          browserExitUntil = -Infinity;
        }
      } catch {
        // Unsupported, denied or interrupted: the fixed viewport still works.
        if (!show.hidden && document.fullscreenElement === show) fullscreenReported=true;
        if (!automatic && !show.hidden) message(t("当前浏览器使用窗口放映","Windowed presentation in this browser"));
      } finally {
        fullscreenPending = false;
      }
    }
    document.addEventListener("fullscreenchange", e => {
      if (e.target !== show || show.hidden) return;
      const entered = document.fullscreenElement === show;
      const browserExit = !entered && fullscreenReported;
      fullscreenReported = entered;
      const b=show.querySelector('[data-trr-action="fullscreen"]');
      if (b) pressed(b,entered);
      if (entered) {browserExitUntil = -Infinity;escReleased = false;}
      // Some browsers reserve Esc. Losing *our* native session is then the
      // only signal. Two queued change events can both observe an empty stack.
      if (browserExit && performance.now()>layerEscUntil) {
        if (dismissLayer()) browserExitUntil = escReleased ? -Infinity : performance.now()+250;
        else leave();
      }
      if (!entered) layerEscUntil = -Infinity;
    });
    function dismissLayer() {
      if (document.activeElement === pageNumber) focus(show);
      else if (cancelZoomEdit()) return true;
      else if (editorial && !tools.querySelector(".trr-view-options").hidden) {
        const trigger=tools.querySelector('[data-trr-action="options"]');
        trigger.click();focus(trigger);
      } else if (!picker.hidden) togglePicker(false);
      else if (!editorial && compact.matches && !tools.hidden) {
        const menu=header.querySelector('[data-trr-action="tools"]');
        menu.click();focus(menu);
      } else if (selectedMark) deselectMark();
      else return false;
      return true;
    }
    show.addEventListener("keyup",e=>{
      if(e.key==="Escape") {
        // WebKit can deliver only keyup before fullscreenchange.
        escReleased=true;
        browserExitUntil=-Infinity;
      }
    });
    function languageControls() {
      const languages = languageGroup.querySelectorAll("[data-lang-toggle]");
      const menu = languageGroup.querySelector("select");
      if (!languages.length && !menu) return;
      const label = t("语言","Language");
      if (menu) {
        const select = menu.cloneNode(true);
        select.dataset.trrAction = "language";
        select.value = root.dataset.lang;
        name(select,label);
        select.addEventListener("change", () => window.TrrReader.language(select.value));
        tools.append(select);
        return;
      }
      const group = box("trr-languages");
      group.setAttribute("role","group");
      name(group,label);
      for (const original of languages) {
        // Mirror labels, not the reader's event bindings or data-lang-toggle.
        const control = original.cloneNode(true);
        const code = control.dataset.langToggle;
        delete control.dataset.langToggle;
        control.dataset.trrAction = "language";
        control.dataset.trrLang = code;
        pressed(control,code===root.dataset.lang);
        control.addEventListener("click",()=>window.TrrReader.language(code));
        group.append(control);
      }
      tools.append(group);
    }
    function editorialTools(full) {
      // Keep the default surface small. Less frequent actions remain in a
      // popover, including the full-screen and system-theme controls.
      const options=box("trr-view-options");
      options.hidden=true;
      const trigger=button("options","",()=>{
        options.hidden=!options.hidden;
        trigger.setAttribute("aria-expanded",String(!options.hidden));
      });
      const key=/Mac|iPhone|iPad/.test(navigator.platform)?"Option":"Alt";
      trigger.append(glyph("M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M15 15l6 6 M10 7v6 M7 10h6"),
        node("span","",key+t("＋滚轮"," + wheel")));
      trigger.title=t("缩放与放映设置","Zoom and presentation settings");
      name(trigger,trigger.title);
      trigger.setAttribute("aria-expanded","false");
      const direction=button("wheel-direction",t("反转滚轮","Reverse scrolling"),()=>{
        reverseWheel=!reverseWheel;
        pressed(direction,reverseWheel);
      });
      pressed(direction,reverseWheel);
      options.append(node("span","",key+t("＋滚轮缩放整页，拖动平移。"," + wheel to zoom; drag to pan.")),direction,full);
      tools.append(trigger,options);
      languageControls();
      const palette=box("trr-palette");
      palette.setAttribute("role","group");
      name(palette,t("主题","Theme"));
      for(const [mode,label,geometry] of [
        ["light",t("浅色模式","Light theme"),"M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1 1 M18 18l1 1 M5 19l1-1 M18 6l1-1"],
        ["dark",t("深色模式","Dark theme"),"M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z"],
        ["system",t("跟随系统","System theme"),""]
      ]) {
        const ctrl=button("theme-"+mode,geometry?"":label,()=>window.TrrReader.theme(mode));
        ctrl.title=label;
        name(ctrl,label);
        pressed(ctrl,root.dataset.themeMode===mode);
        ctrl.dataset.trrMode=mode;
        if(geometry) ctrl.append(glyph(geometry));
        (geometry?palette:options).append(ctrl);
      }
      tools.append(palette);
    }
    function clearInputSelection(input) {
      // Chromium can retain a select-on-focus field's native selection even
      // after its DOM focus and selection range have both been reset.
      const selection=window.getSelection();
      if (selection && input.selectionStart!==input.selectionEnd &&
          String(selection)===input.value.slice(input.selectionStart,input.selectionEnd)) {
        selection.removeAllRanges();
      }
      input.setSelectionRange(0,0);
    }
    function zoomControls() {
      const bar=box("trr-zoom-bar");
      bar.setAttribute("role","group");
      name(bar,t("整页缩放","Slide zoom"));
      const out=button("zoom-out","−",()=>changeZoom(zoom/1.25));
      const more=button("zoom-in","+",()=>changeZoom(zoom*1.25));
      const reset=button("zoom","",()=>changeZoom(1));
      reset.append(glyph("M4 4v6h6 M4 10a8.3 8.3 0 1 1 .6 6"));
      const range=node("input","trr-zoom-range"), percent=node("input","trr-zoom-value");
      range.type="range";
      range.min="100";range.max="500";range.step="1";
      range.value=String(Math.round(zoom*100));
      range.setAttribute("aria-valuetext",range.value+"%");
      range.oninput=()=>changeZoom(range.valueAsNumber/100);
      percent.type="text";
      percent.inputMode="numeric";
      percent.enterKeyHint="done";
      percent.autocomplete="off";
      percent.value=range.value+"%";
      percent.onfocus=()=>percent.select();
      percent.onblur=()=>{
        clearInputSelection(percent);
        percent.value=range.value+"%";
      };
      percent.onkeydown=e=>{
        if (e.key!=="Enter" || e.isComposing) return;
        e.preventDefault();
        const match=/^(\d{3})\s*%?$/.exec(percent.value.trim());
        if (!match || Number(match[1])<100 || Number(match[1])>500) {
          percent.select();
          message(t("请输入 100 至 500 的整数百分比","Enter a whole percentage from 100 to 500"));
          return;
        }
        changeZoom(Number(match[1])/100);
        focus(show);
      };
      for(const [control,label] of [
        [out,t("缩小","Zoom out")],[more,t("放大","Zoom in")],
        [reset,t("重置缩放为 100% (0)","Reset zoom to 100% (0)")],
        [range,t("缩放比例，100% 至 500%","Slide zoom, 100% to 500%")],
        [percent,t("缩放百分比，按回车确认，Esc 取消","Zoom percentage, Enter to apply, Esc to cancel")],
      ]) {
        name(control,label);
        control.title=label;
      }
      reset.setAttribute("aria-keyshortcuts","0");
      bar.append(out,range,more,percent,reset);
      return bar;
    }
    function cancelZoomEdit() {
      if (!document.activeElement?.matches(".trr-zoom-bar input")) return false;
      focus(show); // Blur restores the last committed percentage.
      return true;
    }
    function renderControls() {
      collectGroups();
      const title = box("trr-title");
      const brand = window.TrrReader?.brand?.();
      if (brand) title.append(brand);
      if (editorial) {
        const mark=document.querySelector(".brand-link img");
        if(!brand && mark) {
          const wordmark=box("trr-signature");
          wordmark.append(image(mark.src,""),node("b","","TAFFISH"));
          title.append(wordmark);
        }
        const first=pages.get(deck.slides[0]);
        const text=first.kind==="cover" ? slideName(first) : local(data.project.title);
        const label=node("span","",text);
        label.title=text;
        title.append(label);
      } else if (!brand || !data.brand?.short_name) title.append(node("span","",local(data.project.title)));
      const toolbar = box("trr-bar");
      const menu = button("tools",t("工具","Tools"), () => {
        tools.hidden = !tools.hidden;
        menu.setAttribute("aria-expanded", String(!tools.hidden));
      },"trr-mobile");
      const expanded = !editorial && compact.matches && !show.hidden &&
        header.querySelector('[data-trr-action="tools"]')?.getAttribute("aria-expanded")==="true";
      menu.setAttribute("aria-expanded",String(expanded));
      tools = box("trr-tools");
      tools.hidden = !editorial && compact.matches && !expanded;
      if (data.decks.length > 1) tools.append(selector());
      if (!editorial) languageControls();
      if (!editorial && window.TrrReader?.theme) tools.append(choice(
        [["system",t("系统","System")],["light",t("浅色","Light")],["dark",t("深色","Dark")]],
        root.dataset.themeMode || "light", t("主题","Theme"), mode => {
          window.TrrReader.theme(mode);
          resize();
        }));
      const full = button("fullscreen",t("全屏","Full screen"),()=>{
        if (editorial) tools.querySelector('[data-trr-action="options"]').click();
        focus(show);
        switchFullscreen();
      });
      pressed(full,document.fullscreenElement===show);
      if(editorial) editorialTools(full);
      tools.append(button("laser",editorial?t("激光笔","Laser"):t("激光","Laser"),()=>changeTool("laser")),
        button("pen",t("画笔","Pen"),()=>changeTool("pen")));
      const zoomBar=zoomControls();
      if(!editorial) tools.append(zoomBar,full);
      const exit=button("close",editorial?t("退出放映","Exit"):t("退出","Exit"),()=>leave());
      toolbar.append(title,tools);
      if(!editorial) toolbar.append(menu,exit);
      const drawbar = box("trr-drawbar");
      drawbar.setAttribute("role","group");
      name(drawbar,t("画笔工具","Pen tools"));
      drawbar.setAttribute("aria-keyshortcuts","Tab Shift+Tab");
      const cycle = node("kbd","trr-cycle","Tab");
      cycle.title=t("Tab 切换笔形，Shift+Tab 反向切换","Tab: next shape, Shift+Tab: previous shape");
      const editHint=t("单击图形或矩形内部选中，再拖动或调整圆点；Delete 删除，Esc 取消",
        "Click a mark or inside a rectangle, then drag it or its handles. Delete removes; Esc cancels.");
      drawbar.setAttribute("aria-description",editHint);
      [t("自由画","Freehand"),t("矩形","Box"),t("直线","Line"),t("箭头","Arrow")].forEach((label,i) => {
        const b = button("shape",label,()=>{if(!stroke) {deselectMark();shape=i;updateTool();}});
        if(editorial) {
          name(b,label);
          b.title=label+(i===1?t(" · Shift 正方形"," · Shift: square"):i>1?t(" · Shift 每 45° 吸附"," · Shift: snap to 45°"):"");
          b.replaceChildren(glyph(["M2 16Q12-5 10 11T22 10","M3 5h18v14H3Z","M4 19L20 5","M4 20L20 4H9M20 4v11"][i]),
            node("span","",label));
        }
        if(i) b.title=[b.title || label,editHint].join("\n");
        b.dataset.shape = String(i);
        drawbar.append(b);
      });
      drawbar.append(cycle);
      const undo=button("undo",t("撤销","Undo"),()=>editNotes(false));
      const clear=button("clear",t("清除","Clear"),()=>editNotes(true));
      const done=button("done",t("完成","Done"),()=>{changeTool("pen"); focus(show);});
      undo.setAttribute("aria-keyshortcuts","Z Control+Z Meta+Z");
      clear.setAttribute("aria-keyshortcuts","X");
      exit.setAttribute("aria-keyshortcuts","Escape");
      drawbar.append(undo,clear,done);
      if(editorial) {
        // Keep the palette beside its trigger. Compact headers swap out
        // secondary controls in the same row, not the title or the canvas.
        for(const [b,path] of [[undo,"M9 5 3 11l6 6 M3 11h11q6 0 6 8"],[clear,"M4 6h16 M9 3h6 M6 6l1 15h10l1-15 M10 10v7 M14 10v7"],[done,"M4 12l5 5L20 6"]]) {
          b.title=b.textContent;
          name(b,b.title);
          b.replaceChildren(glyph(path),node("span","",b.title));
        }
        const pen=tools.querySelector('[data-trr-action="pen"]');
        for(const [b,path] of [[pen,"M4 20l1-5L17 3l4 4L9 19Z M14 6l4 4"],[exit,"M5 5l14 14M5 19L19 5"]]) {
          b.title=b.textContent;
          name(b,b.textContent);
          b.replaceChildren(glyph(path),node("span","",b.textContent));
        }
        drawbar.id="trr-pen-tools";
        pen.setAttribute("aria-controls",drawbar.id);
        tools.append(drawbar,exit);
        header.replaceChildren(toolbar);
      } else header.replaceChildren(toolbar,drawbar);
      const keys = editorial?[["laser","Q"],["pen","W"],["close","Esc"],["undo","Z"],["clear","X"]]:
        [["laser","Q"],["pen","W"],["zoom",t("Alt + 滚轮","Alt + wheel")]];
      for (const [action,key] of keys) header.querySelector('[data-trr-action="'+action+'"]').dataset.key = key;
      header.querySelector('[data-trr-action="pen"]').setAttribute("aria-keyshortcuts","W P");
      header.querySelector('[data-trr-action="laser"]').setAttribute("aria-keyshortcuts","Q L");
      chapters.replaceChildren();
      name(chapters,t("章节进度","Chapter progress"));
      const rail=editorial?box("trr-rail"):chapters;
      if(editorial) chapters.append(node("span","trr-current"),rail);
      for (const group of groups) {
        const col = box("trr-chapter");
        const prefix=editorial?(groups.indexOf(group)+1)+" ":"";
        const title = button("chapter",prefix+shorthand(group),()=>select(group.slides[0]));
        title.title = title.textContent;
        title.tabIndex = -1;
        col.append(title);
        const segments = box("trr-segments");
        group.slides.forEach(id=>{
          const segment = button("segment","",()=>select(id));
          segment.dataset.page = id;
          segment.tabIndex = -1;
          segment.title = slideName(pages.get(id));
          name(segment,title.title+" · "+(pageIndex(id)+1)+". "+segment.title);
          segments.append(segment);
        });
        col.append(segments);
        rail.append(col);
      }
      chapters.hidden = !groups.length;
      const pageSelect = box("trr-number");
      pageNumber = node("input");
      pageNumber.inputMode = "numeric";
      pageNumber.type = "text";
      pageNumber.style.width = Math.max(2, String(deck.slides.length).length)+3+"ch";
      name(pageNumber,t("输入页码后按回车","Page number, press Enter to jump"));
      pageNumber.onfocus = () => pageNumber.select();
      pageNumber.onblur = () => {
        clearInputSelection(pageNumber);
        pageNumber.value=String(current ? pageIndex(current.slide.id)+1 : 1);
      };
      pageNumber.onkeydown = e=>{
        if (e.key==="Enter") {
          e.preventDefault();
          const id = deck.slides[Number(pageNumber.value)-1];
          if (id) {focus(show);select(id);}
          else {pageNumber.select();message(t("请填写有效页码","Choose a valid page number"));}
        }
      };
      pageSelect.append(pageNumber,node("span","","/ "+deck.slides.length));
      backButton = button("back",t("返回","Back"),back);
      prevButton = button("prev",t("上一页","Previous"),()=>step(-1));
      nextButton = button("next",t("下一页","Next"),()=>step(1),"trr-primary");
      // Let both labels set the intrinsic width, including translated text.
      nextButton.replaceChildren(node("span","",nextButton.textContent),
        node("span","",editorial?t("结束","Exit"):t("结束","Finish")));
      const read = button("inspect",t("查看正文","View in report"),()=>leave(true));
      const grid = button("picker",t("选页","Slides"),()=>togglePicker());
      grid.setAttribute("aria-expanded","false");
      const nav = box("trr-nav");
      if(editorial) {
        grid.title=t("缩略导航","Slide navigator")+" (G)";
        name(grid,grid.title);
        grid.textContent="▦";
        grid.setAttribute("aria-keyshortcuts","G");
        backButton.textContent="↩ "+backButton.textContent;
        prevButton.title=t("上一页 · ← 或 Shift + 空格","Previous · ← or Shift + Space");
        read.title=t("查看正文依据","View in report");
        name(read,read.title);
        read.replaceChildren(node("span","trr-inspect-label",read.title),
          node("span","trr-inspect-short",t("正文","Report")));
        nav.append(backButton,prevButton,pageSelect,grid,nextButton);
        footer.replaceChildren(read,zoomBar,nav);
      } else {
        nav.append(backButton,prevButton,pageSelect,nextButton);
        footer.replaceChildren(read,box("trr-current"),grid,nav);
      }
      updateTool();
      updateNav();
    }
    function updateNav() {
      const id = current?.slide.id;
      const index = pageIndex(id);
      pageNumber.value = String(Math.max(1,index+1));
      backButton.disabled = !history.length;
      prevButton.disabled = index<=0;
      nextButton.disabled = index<0;
      const last=index===deck.slides.length-1;
      nextButton.firstChild.style.visibility=last?"hidden":"visible";
      nextButton.lastChild.style.visibility=last?"visible":"hidden";
      nextButton.title=last?t("结束放映并返回正文","Exit presentation and return to report"):t("下一页 · → 或空格","Next · → or Space");
      const read = footer.querySelector('[data-trr-action="inspect"]');
      read.disabled = !current || (editorial && !anchor(current.slide));
      const group = groups.find(g=>g.slides.includes(id));
      const part = group ? group.slides.indexOf(id)+1+" / "+group.slides.length : "";
      const label = show.querySelector(".trr-current");
      if(editorial) {
        const here=groups.indexOf(group)+1;
        chapters.hidden=!group;
        label.textContent=group?t("第 "+here+" 章","Chapter "+here)+" · "+t("章内 ","Slide ")+part.replaceAll(" ",""):"";
        show.dataset.kind=current?.slide.kind || "cover";
        show.classList.toggle("trr-front",!!current?.slide.front_matter);
        read.title=read.disabled?t("此页没有对应的正文依据","No linked evidence for this slide"):t("查看正文依据","View in report");
        const number=current?.el?.querySelector(".trr-folio");
        if(group && number) {
          const content=group.slides.filter(s=>!pages.get(s).chapter_intro && pages.get(s).kind!=="chapter");
          const sub=content.indexOf(id)+1;
          number.textContent=t("第 "+here+" 章","Chapter "+here)+(sub && group.slides.length>1?" › "+here+"."+sub:"");
        }
        if(!picker.hidden) for(const tile of picker.querySelectorAll("[data-page]")) {
          if(tile.dataset.page===id) {
            tile.setAttribute("aria-current","page");
            tile.scrollIntoView({block:"nearest",inline:"nearest",behavior:"instant"});
          } else tile.removeAttribute("aria-current");
        }
      } else label.textContent = group ? shorthand(group)+" · "+t("章内页 ","Slide ")+part : slideName(current?.slide || {});
      label.title = label.textContent;
      // One stop for the entire rail, including when a classic deck starts
      // on an ungrouped cover. Arrow preview never moves the current marker.
      const firstSegment = chapters.querySelector("[data-page]");
      for (const b of chapters.querySelectorAll("[data-page]")) {
        const here=b.dataset.page === id;
        b.tabIndex = (here || (!group && b===firstSegment)) ? 0 : -1;
        if(editorial) b.dataset.past=String(pageIndex(b.dataset.page)<index);
        b.closest(".trr-chapter").classList.toggle("trr-highlight", !!group?.slides.includes(b.dataset.page));
        if (here) {
          b.setAttribute("aria-current","page");
          b.scrollIntoView({block:"nearest",inline:"nearest",behavior:"instant"});
        } else b.removeAttribute("aria-current");
      }
      show.dataset.deck = deck.id;
      show.dataset.slide = id || "";
    }
    function togglePicker(visible=picker.hidden) {
      clearLaser();
      picker.hidden = !visible;
      const launch = footer.querySelector('[data-trr-action="picker"]');
      launch.setAttribute("aria-expanded",String(visible));
      if(editorial) {
        show.classList.toggle("trr-browsing",visible);
        resize();
      } else for (const el of [header,chapters,stage,footer,map]) el.inert=visible;
      picker.replaceChildren();
      if (!visible) {focus(launch);return;}
      picker.setAttribute("role",editorial?"navigation":"dialog");
      name(picker,t("选择放映页","Slide picker"));
      const close=button("hide-picker",t("收起","Close"),()=>togglePicker(false));
      const tray=editorial?box("trr-tray"):picker;
      if(editorial) {
        const heading=box("trr-tray-head");
        name(close,close.textContent);
        close.textContent="×";
        heading.append(node("strong","",t("缩略导航","Slide navigator")),node("small","",t("Esc / G 收起","Esc / G to close")),close);
        picker.append(heading,tray);
      } else picker.append(close);
      let spot = close;
      for (const id of deck.slides) {
        const slide=pages.get(id);
        const link=button("thumbnail","",()=>{if(!editorial) togglePicker(false);select(id);});
        link.dataset.page=id;
        const src=source(slide,0) || local(slide.artwork);
        if(editorial) {
          const art=box("trr-thumb");
          if(src) art.append(image(src,""));
          if(slide.layout==="pair") art.append(image(source(slide,1),""));
          if(!src) {
            const lines=slide.kind==="agenda" ? Math.min(10,groups.length) : 3;
            for(let i=0;i<lines;i++) art.append(node("i"));
          }
          const caption=box("trr-thumb-caption");
          caption.append(node("b","",pageIndex(id)+1),node("span","",slideName(slide)));
          link.append(art,caption);
        } else {
          if (src) link.append(image(src,""));
          link.append(node("span","",(pageIndex(id)+1)+". "+slideName(slide)));
        }
        if (current?.slide.id===id) {
          spot=link;
          link.setAttribute("aria-current","page");
        }
        tray.append(link);
      }
      focus(spot);
      spot.scrollIntoView({block:"nearest",inline:"nearest",behavior:"instant"});
    }

    function agendaFor(body) {
      const map=data.project.research_map?.groups || [];
      const included=new Set();
      const list=box("trr-agenda-list");
      function addGroup(ids,item) {
        const row=box("trr-topic"),entries=box("trr-agenda-chapters");
        if(item) {
          const label=local(item.agenda_label || item.title);
          row.append(node("strong","",label));
          entries.setAttribute("role","group");
          name(entries,label);
        }
        for(const sid of ids) {
          const group=groups.find(g=>g.id===sid);
          if(!group || included.has(sid)) continue;
          included.add(sid);
          const first=pages.get(group.slides[0]);
          const description=item?.chapters?.[sid];
          const title=local(first.agenda_title || description?.label || nodes.get(sid)?.title,sid);
          const number=String(description?.number ?? groups.indexOf(group)+1).replace(/^([1-9])$/,"0$1");
          const link=button("agenda","",()=>select(first.id));
          link.append(node("span","trr-ordinal",number),node("span","",title));
          entries.append(link);
        }
        if(entries.childElementCount) {
          row.append(entries);
          list.append(row);
        }
      }
      for(const item of map) addGroup(item.sections,item);
      // Preserve access to chapters omitted by a partial reading map.
      addGroup(groups.map(g=>g.id));
      if(list.childElementCount) body.append(list);
    }
    function buildPage(slide) {
      const el=box("trr-page");
      el.dataset.layout=slide.layout || "single";
      el.dataset.kind=slide.kind || "content";
      const title=node("h2","",(!editorial && local(slide.agenda_title)) || slideName(slide));
      title.setAttribute("aria-live","polite");
      const copy=editorial?box("trr-copy"):el;
      const destination = nodes.get(slide.reader_section);
      if(editorial) {
        el.append(copy);
        if(destination) {
          const heading=box("trr-project-heading");
          const evidence=button("evidence",t("正文 · ","Report · ")+local(destination.title),()=>leave(true));
          heading.append(node("span",slide.front_matter?"":"trr-folio"),title,evidence);
          copy.append(heading);
        } else copy.append(title);
      } else {
        if (slide.chapter_intro || slide.chapter_label) {
        const section=nodes.get(chapterId(slide.reader_section));
        el.append(node("strong","",local(slide.chapter_label || section?.title)));
        }
        el.append(title);
      }
      const body=box("trr-body");
      if(slide.rows_layout) body.dataset.rows=slide.rows_layout;
      if (slide.overview) {
        const overview=node("ul");
        for (const point of slide.overview) overview.append(node("li","",local(point)));
        (editorial?body:el).append(overview);
      }
      if (slide.summary || slide.summary_short) {
        const summary=node("p","trr-summary",local((compact.matches && slide.summary_short) || slide.summary || slide.summary_short));
        if(editorial && slide.summary && summary.textContent!==local(slide.summary)) summary.title=local(slide.summary);
        copy.append(summary);
      }
      el.append(body);
      const gallery = [];
      if (slide.artwork) body.append(image(local(slide.artwork),local(slide.artwork_alt)));
      if (editorial && slide.kind==="agenda") {
        agendaFor(body);
      } else if (slide.kind === "agenda") {
        const agenda = data.project.research_map?.groups || [];
        const links = agenda.length ? agenda : groups.map(g=>({title:shorthand(g),sections:[g.id]}));
        for (const item of links) {
          const itemBox = box("trr-topic");
          if (agenda.length) itemBox.append(node("strong","",local(item.title)));
          for (const sid of item.sections) {
            const group=groups.find(g=>g.id===sid);
            if (group) itemBox.append(button("agenda",shorthand(group),()=>select(group.slides[0])));
          }
          if(itemBox.querySelector("button")) body.append(itemBox);
        }
      } else if (slide.layout === "models") {
        for (const id of slide.components) {
          const card=modelCard(id,gallery);
          gallery.push(card);
          body.append(card.el);
        }
      } else {
        for (const [i,id] of (slide.components || []).entries()) {
          const c=component(id);
          const src=source(slide,i);
          if (!src) continue;
          const fig=node("figure","trr-figure");
          fig.dataset.component=id;
          const label=local(slide.figures?.[i]?.label);
          if (label) fig.append(node("strong","",label));
          fig.append(image(src,local(c.alt || c.title)));
          const caption=editorial?"":local(slide.figures?.[i]?.legend || c.caption);
          if (caption) fig.append(node("figcaption","",caption));
          body.append(fig);
        }
        if (slide.table && slide.rows_layout==="strip") {
          const strip=box("trr-strip");
          for(const row of slide.table.rows) {
            const dl=node("dl");
            row.forEach((v,i)=>{
              const pair=box();
              pair.append(node("dt","",local(slide.table.headers[i])),node("dd","",local(v)));
              dl.append(pair);
            });
            strip.append(dl);
          }
          if (slide.table.note) strip.append(node("small","",local(slide.table.note)));
          body.append(strip);
        } else if (slide.table) {
          const pane=box("trr-table");
          pane.tabIndex=0;
          const table=node("table"),head=table.createTHead().insertRow(),rows=table.createTBody();
          for (const value of slide.table.headers) head.append(node("th","",local(value)));
          for (const row of slide.table.rows) {
            const tr=rows.insertRow();
            for (const value of row) tr.append(node("td","",local(value)));
          }
          pane.append(table);
          if (slide.table.note) pane.append(node("small","",local(slide.table.note)));
          body.append(pane);
        }
      }
      // Reuse the reader's canonical swatches, including dash patterns and missing markers.
      const seen=new Set();
      for(const id of slide.components || []) {
        const legend=$id(id)?.querySelector(".trr-legend");
        const key=JSON.stringify(component(id).legend);
        if(legend && !seen.has(key)) {
          seen.add(key);
          el.append(legend.cloneNode(true));
        }
      }
      if (slide.figure_legend) el.append(node("p","trr-legend",local(slide.figure_legend)));
      const citations = new Set(slide.citations || []);
      for (const id of slide.components || []) {
        for (const key of component(id).citations || []) citations.add(key);
      }
      if (destination || slide.target_slide || citations.size) {
        const row=box("trr-links");
        if (!editorial && destination) row.append(button("evidence",t("正文 · ","Report · ")+local(destination.title),()=>leave(true)));
        for (const id of slide.components || []) {
          const c=component(id);
          if (!nodes.has(id)) continue;
          if (slide.components.length>1 || c.citations?.length) {
            const link=button("source",t("依据 · ","Source · ")+local(c.title,id),()=>leave(true,id));
            link.dataset.component=id;
            row.append(link);
          }
        }
        for (const key of citations) {
          // The projected edition already owns the definitive bibliography and numbering.
          const ref=$id("trr-reference-"+key);
          if (!ref) continue;
          const link=node("a","","["+ref.value+"]");
          link.href="#"+ref.id;
          link.dataset.trrAction="citation";
          name(link,t("参考文献 ","Reference ")+ref.value);
          link.addEventListener("click",event=>{
            event.preventDefault();
            leave(true,ref.id);
          });
          row.append(link);
        }
        if (slide.target_slide) row.append(button("case",t("前往 · ","Go to · ")+slideName(pages.get(slide.target_slide)),()=>select(slide.target_slide)));
        if(row.childElementCount) el.append(row);
      }
      if (data.brand?.footer) el.append(node("small","trr-legend",local(data.brand.footer)));
      const ink=document.createElementNS("http://www.w3.org/2000/svg","svg");
      ink.classList.add("trr-ink");
      ink.setAttribute("aria-hidden","true");
      el.append(ink);
      const page = {el,slide,gallery,ink,language:root.dataset.lang,
        dispose(){
          clearTimeout(page.timeout);
          page.cancel?.();
          gallery.forEach(card=>card.dispose());
          el.remove();
        },
        async ready() {
          const images = Array.from(el.querySelectorAll("img"), img=>img.decode());
          const drawings = gallery.slice(0,compact.matches?1:4).map(card=>card.mount());
          await Promise.all([...drawings,...images]);
          if(editorial) {
            const figures=Array.from(body.querySelectorAll(".trr-figure img"));
            const ratios=figures.map(img=>img.naturalWidth/Math.max(1,img.naturalHeight)||1);
            if(slide.layout==="pair") {
              const least=Math.min(...ratios);
              for(const [i,img] of figures.entries()) {
                img.parentElement.style.setProperty("--ratio",ratios[i]/least);
              }
            }
            if(slide.layout==="figure_table" && ratios[0]>1.65) body.dataset.wide="true";
          }
          await frame();
        }
      };
      return page;
    }

    // Reveal the committed frame only. No second DOM, outgoing overlay,
    // animation queue or transform competing with the page's zoom and ink.
    const reducedMotion=matchMedia("(prefers-reduced-motion: reduce)");
    let entrance=null;
    function stopReveal() {
      entrance?.cancel();
      entrance=null;
    }
    function reveal(el,opacity) {
      stopReveal();
      if (!el?.animate || reducedMotion.matches || document.hidden || matchMedia("print").matches) return;
      const animation=el.animate([{opacity},{opacity:1}],{
        id:"trr-page-enter",duration:160,easing:"ease-out"
      });
      entrance=animation;
      animation.onfinish=()=>{if(entrance===animation) entrance=null;};
    }
    reducedMotion.addEventListener("change",stopReveal);
    window.addEventListener("beforeprint",stopReveal);
    window.addEventListener("pagehide",stopReveal);
    function cancelPending() {
      pending?.dispose();
      pending = null;
      delete show.dataset.loading;
      stage.removeAttribute("aria-busy");
    }
    async function select(id, mode="visit", selected=deck) {
      cancelPending();
      if (!id || !selected.slides.includes(id)) return;
      if (current?.slide.id===id && mode==="visit") {
        // Cancelling a pending step must not cancel a concurrent translation.
        if (current.frozen || current.language!==root.dataset.lang) select(id,"reload");
        return;
      }
      const repaint=mode==="reload" && current?.slide.id===id && selected===deck;
      finish();
      if (repaint) penCursor();
      else deselectMark();
      clearLaser();
      const next=buildPage(pages.get(id));
      next.navigation={mode,selected};
      pending=next;
      show.dataset.loading=id;
      stage.setAttribute("aria-busy","true");
      next.el.classList.add("trr-preparing");
      next.el.inert=true;
      stage.append(next.el);
      // A frame may be expensive. Release old contexts before preparing replacements.
      if (current?.gallery.length && next.gallery.length) {
        current.frozen=true;
        current.gallery.forEach(c=>c.freeze());
      }
      try {
        await Promise.race([next.ready(),new Promise((resolve,reject)=>{
          next.cancel=resolve;
          next.timeout=setTimeout(()=>reject(new Error("slide preparation timeout")),20000);
        })]);
      } catch (error) {
        if (pending===next) {
          cancelPending();
          message(t("无法显示此页","Cannot display slide")+": "+String(error.message));
          if (current?.frozen) current.gallery.slice(0,compact.matches?1:4).forEach(c=>c.mount());
        }
        return;
      } finally {clearTimeout(next.timeout);next.cancel=null;}
      if (pending!==next || show.hidden) return;
      const opening=!current, changed=current?.slide.id!==id;
      const translated=repaint && current.language!==next.language;
      if (mode==="deck") {
        deck=selected; history=[];
        if (!picker.hidden) togglePicker(false);
        renderControls();
      } else if (mode==="back") history.pop();
      else if (mode==="visit" && current) history.push(current.slide.id);
      // Capture at commit, not at request time: a slow decode must not undo
      // any zoom or pan performed while the old page was still visible.
      const view=repaint && {left:stage.scrollLeft,top:stage.scrollTop};
      stopReveal();
      if (!map.hidden) hideMap(); // Rebind observers to the new page and models.
      current?.dispose();
      current=next;
      pending=null;
      cancelPending();
      current.el.classList.remove("trr-preparing");
      current.el.inert=false;
      changeZoom(repaint ? zoom : 1);
      // Apply offsets after the scaled page has restored the scroll range.
      // At 100% this also preserves scrolling in long, narrow slides.
      stage.scrollLeft=view ? view.left : 0;
      stage.scrollTop=view ? view.top : 0;
      mapUpdate();
      redraw();
      updateNav();
      if (!show.contains(document.activeElement)) focus(show);
      if (changed) reveal(current.el, opening ? .88 : .72);
      else if (translated) reveal(current.el,.78);
    }
    function step(delta) {
      if (!current) return;
      // Repeated steps may arrive before decode/first paint. Skip intermediate
      // requests, not keystrokes; only a displayed last page can end the show.
      const request=pending?.navigation;
      const base=request?.mode==="visit" && request.selected===deck ? pending : current;
      const i=pageIndex(base.slide.id)+delta;
      if (i>=deck.slides.length) {
        if (!pending) leave();
      }
      else if (i>=0) select(deck.slides[i]);
    }
    function back() {
      if (history.length) select(history.at(-1),"back");
    }

    function modelCard(id, gallery) {
      const template = $id("trr-resources")?.content;
      const record=($id(id) || template?.getElementById(id))?.querySelector("[data-structure-payload]");
      const c=component(id);
      const payload=record && JSON.parse(record.textContent);
      const el=box("trr-model");
      el.dataset.component=id;
      const controls=box("trr-model-controls");
      const viewer=box("trr-model-view");
      viewer.tabIndex=0;
      name(viewer,local(c.title,id)+" · "+t("方向键旋转，0 重置","Arrows rotate, 0 resets"));
      const status=node("small","trr-model-status");
      status.dataset.structureStatus="";
      const stageEl=box("trr-model-stage");
      stageEl.dataset.structureNglStage="";
      const preview=node("canvas","trr-preview");
      preview.width=420;
      preview.height=260;
      viewer.append(stageEl,preview);
      el.append(node("strong","",local(c.title,id)),viewer,status,controls);
      if (!payload) {
        status.textContent=t("未找到模型","Model unavailable");
        return {el,mount(){return Promise.reject(new Error(id));},freeze(){},dispose(){}};
      }
      const chains=new Set();
      for (const model of payload.models) for(const atom of model.atoms || []) if (atom.chain) chains.add(atom.chain);
      let instance=null, disposed=false, generation=0;
      const card={el,mount,freeze,resize(){instance?.handleResize();},dispose(){disposed=true;freeze();}};
      function trace() {
        const ctx=preview.getContext("2d");
        const atoms=payload.models.flatMap(m=>m.atoms||[]);
        let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;
        for (const a of atoms) {
          xmin=Math.min(xmin,a.x);xmax=Math.max(xmax,a.x);
          ymin=Math.min(ymin,a.y);ymax=Math.max(ymax,a.y);
        }
        const k=Math.min(380/Math.max(1,xmax-xmin),220/Math.max(1,ymax-ymin));
        ctx.clearRect(0,0,420,260);
        ctx.lineWidth=2;
        for(const m of payload.models) {
          ctx.beginPath();
          ctx.strokeStyle=m.color;
          let last;
          for (const a of m.atoms||[]) {
            const x=210+(a.x-(xmin+xmax)/2)*k, y=130-(a.y-(ymin+ymax)/2)*k;
            if (last && a.chain===last.chain) ctx.lineTo(x,y);
            else ctx.moveTo(x,y);
            last=a;
          }
          ctx.stroke();
        }
      }
      function freeze() {
        generation++;
        instance?.dispose();
        instance=null;
        stageEl.replaceChildren();
        preview.hidden=false;
        controls.hidden=true;
        el.dataset.runtime="preview";
        status.textContent=t("静态预览 · 点按查看","Static preview · tap to explore");
      }
      async function mount() {
        if (disposed || instance) return;
        controls.hidden=false;
        el.dataset.runtime="loading";
        status.textContent=t("载入中…","Loading…");
        const ticket=++generation;
        await frame();
        if (disposed || instance || ticket!==generation) return;
        if (payload.runtime==="builtin") {
          const cv=node("canvas");
          cv.dataset.structureCanvas="";
          stageEl.append(cv);
        }
        const own=instance=window.TrrStructure.mount(el,payload);
        const type=await own.ready;
        if (disposed || instance!==own) return;
        own.handleResize();
        const chain=controls.querySelector("select");
        if (chain?.value) own.chain(chain.value);
        el.dataset.runtime=type;
        preview.hidden=true;
      }
      const activate=async ()=>{
        if (instance || disposed || pending || el.dataset.runtime==="loading") return;
        if (compact.matches) for(const other of gallery) if (other!==card) other.freeze();
        try {await mount();} catch (e) {if(!disposed){freeze();message(String(e.message));}}
      };
      viewer.addEventListener("click",activate);
      viewer.addEventListener("keydown", e=>{
        if (!navKeyboard) return;
        if (e.key==="Enter") {e.preventDefault();activate();}
        const rot={ArrowUp:[0,-18],ArrowDown:[0,18],ArrowLeft:[-18,0],ArrowRight:[18,0]}[e.key];
        if (rot || e.key==="0") {
          e.stopPropagation();
          e.preventDefault();
          if (rot) instance?.rotate(...rot);
          else instance?.reset();
        }
      });
      function toggle(label,key,id) {
        const wrap=node("label"),cb=node("input");
        cb.type="checkbox";
        cb.value=id;
        cb.dataset[key]="";
        cb.checked=true;
        wrap.append(cb,document.createTextNode(local(label,id)));
        controls.append(wrap);
      }
      for (const m of payload.models) toggle(m.label,"structureModelToggle",m.id);
      for (const s of payload.siteGroups || []) toggle(s.label,"structureSiteToggle",s.id);
      if (chains.size) controls.append(choice([["",t("全部链","All chains")],...Array.from(chains,x=>[x,x])],
        "",t("链","Chain"),v=>instance?.chain(v)));
      controls.append(button("reset-model",t("复位","Reset"),()=>instance?.reset()));
      const expand=button("expand-model",t("放大","Enlarge"),()=>{
        const open=el.classList.toggle("trr-isolated");
        for (const other of gallery) if (other!==card) other.el.hidden=open;
        expand.textContent=open?t("比较","Compare"):t("放大","Enlarge");
        el.parentNode.classList.toggle("trr-single",open);
        requestAnimationFrame(()=>instance?.handleResize());
        el.scrollIntoView({block:"nearest"});
      });
      controls.append(expand);
      const dl=node("dl","trr-metrics");
      for (const metric of c.metrics || []) {
        const group=box();
        group.append(node("dt","",local(metric.label)), node("dd","",
          metric.missing?t("缺测","Missing"):[metric.value,local(metric.unit)].join(" ")));
        const direction=({higher:t("越高","Higher"),lower:t("越低","Lower"),neutral:t("中性","Neutral"),target:t("目标","Target")})[metric.direction];
        const details = [direction,metric.range,t("分母 ","Denominator ")+local(metric.denominator),metric.source]
          .map(v=>Array.isArray(v)?v.join(" – "):local(v)).filter(Boolean).join(" · ");
        if(details) group.append(node("small","",details));
        dl.append(group);
      }
      el.append(dl);
      trace();freeze();
      return card;
    }

    // SVG and the source share the page's transform; store only local coordinates.
    let stroke, pan, lastLayout, selectedMark;
    function memoKey() {
      // A translation may wrap into more lines. Keep a stack per slide and
      // viewport layout, not per language or translated content height.
      return JSON.stringify([deck.id,current.slide.id,stage.offsetWidth,show.offsetHeight]);
    }
    function inkSize() {
      return [current.el.offsetWidth,current.el.offsetHeight];
    }
    function projected(line,[w,h]) {
      // Never rewrite the points in undo records: repeated language changes
      // must return to the original geometry without accumulating rounding.
      const [width,height]=line.size;
      if (w===width && h===height) return line.points;
      return line.points.map(([x,y])=>[x*w/width,y*h/height]);
    }
    function updateTool() {
      show.dataset.tool=tool;
      laser.hidden=tool!=="laser";
      for(const action of ["pen","laser"]) pressed(header.querySelector('[data-trr-action="'+action+'"]'),tool===action);
      header.querySelector(".trr-drawbar").hidden=tool!=="pen";
      if (editorial) header.querySelector('[data-trr-action="pen"]').setAttribute("aria-expanded",String(tool==="pen"));
      header.querySelector('[data-trr-action="pen"]').title=tool==="pen"
        ? t("W 收起画笔，Tab 切换笔形，Shift+Tab 反向切换","W: put pen away, Tab: next shape, Shift+Tab: previous shape")
        : t("切换画笔（W）","Toggle pen (W)");
      header.querySelectorAll("[data-shape]").forEach(b=>pressed(b,Number(b.dataset.shape)===shape));
    }
    function changeTool(mode) {
      finish();
      deselectMark();
      clearLaser();
      tool=tool===mode?"":mode;
      if (header.querySelector(".trr-drawbar").contains(document.activeElement) ||
          (tool==="pen" && (chapters.contains(document.activeElement) || header.contains(document.activeElement)))) focus(show);
      updateTool();
      if(current) redraw();
    }
    function pathFor(line,size) {
      const pts=projected(line,size);
      const [x,y]=pts[0], [r,b]=pts.at(-1);
      if (line.shape===0) return "M"+pts.join(" L")+(pts.length===1?" l0.001 0":"");
      if (line.shape===1) return "M"+x+","+y+" H"+r+" V"+b+" H"+x+" Z";
      if (line.shape===2) return "M"+x+","+y+" L"+r+","+b;
      return "M"+arrowVertices(pts).join(" L")+" Z";
    }
    function arrowVertices([[x,y],[r,b]]) {
      const d=Math.hypot(r-x,b-y)||1, ux=(r-x)/d, uy=(b-y)/d;
      // A point-to-point wedge. At reference size the last 63 of 688 units
      // form the head; its span is twice the neck. Keep short marks legible.
      const cap=Math.min(d*.36,clamp(d*63/688,16,90)), wing=cap*46/63, neck=wing/2;
      const vertex=(along,width)=>[x+ux*along-uy*width,y+uy*along+ux*width];
      const joint=d-cap;
      // The first few pixels flare from a single tip into a hairline, so
      // a long, thin shaft remains visible on light projection backgrounds.
      const flare=Math.min(joint*.08,3), hair=Math.min(1,neck*.12)+neck*flare/joint;
      return [[x,y],vertex(flare,hair),vertex(joint,neck),vertex(joint,wing),[r,b],
        vertex(joint,-wing),vertex(joint,-neck),vertex(flare,-hair)];
    }
    // Keep undo as small splice records, never copies of a page's freehand samples.
    function revise(key,index,count,...after) {
      if (!notes.has(key)) notes.set(key,{lines:[],undo:[]});
      const {lines,undo}=notes.get(key);
      if (index<0) return;
      const before=lines.splice(index,count,...after);
      undo.push({index,before,count:after.length});
    }
    let hoveredMark=null;
    function penCursor(cursor="",target=null) {
      if (target!==hoveredMark) {
        hoveredMark?.classList.remove("trr-ink-hover");
        target?.classList.add("trr-ink-hover");
        hoveredMark=target;
      }
      stage.style.setProperty("--trr-pen-cursor",cursor);
    }
    function deselectMark() {
      penCursor();
      if (!selectedMark) return;
      if (stroke?.edit) stroke=null; // Escape rolls a live edit back.
      selectedMark=null;
      if (current?.ink) redraw();
    }
    function grips(line,[a,b]) {
      if (line.shape!==1) return [a,b];
      return [a,[b[0],a[1]],b,[a[0],b[1]]];
    }
    function hitMark(p,touch) {
      const [x,y]=p, lines=notes.get(memoKey())?.lines || [];
      const size=inkSize();
      const near=([u,v])=>Math.hypot(x-u,y-v)*zoom;
      if (selectedMark) {
        const points=projected(selectedMark,size);
        const handles=grips(selectedMark,points);
        const grip=handles.reduce((i,q,j)=>near(q)<near(handles[i])?j:i,0);
        if (near(handles[grip])<=(touch?24:16)) {
          const [a,b]=points;
          const dx=b[0]-a[0],dy=b[1]-a[1];
          let cursor=(dx*dy>=0)!==(selectedMark.shape===1 && grip%2===1)?"nwse-resize":"nesw-resize";
          if (selectedMark.shape!==1) {
            if (Math.abs(dx)>2*Math.abs(dy)) cursor="ew-resize";
            if (Math.abs(dy)>2*Math.abs(dx)) cursor="ns-resize";
          }
          return {line:selectedMark,grip,cursor,target:current.ink.children[lines.length+grip]};
        }
      }
      // Use screen-space distances. A nearby edge wins over a box interior;
      // prefer the most recent mark only when the distances tie.
      const tolerance=touch?18:12;
      function distance([u,v],[r,s]) {
        const dx=r-u,dy=s-v;
        const t=clamp(((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy||1),0,1);
        return near([u+t*dx,v+t*dy]);
      }
      let best=null, inside=null, nearest=Infinity;
      for(let i=lines.length-1;i>=0;i--) {
        const line=lines[i];
        if(!line.shape) continue;
        const target=current.ink.children[i];
        const hit={line,grip:-1,cursor:line===selectedMark?"move":"pointer",target};
        const points=projected(line,size);
        const [[u,v],[r,s]]=points;
        if(line.shape===1 && !inside && (x-u)*(x-r)<=0 && (y-v)*(y-s)<=0) inside=hit;
        const corners=line.shape===3?arrowVertices(points):grips(line,points);
        let d=distance(corners[0],corners[1]);
        if (line.shape!==2) for(let j=1;j<corners.length;j++) {
          d=Math.min(d,distance(corners[j],corners[(j+1)%corners.length]));
        }
        if(line.shape===3 && target?.isPointInFill(new DOMPoint(x,y))) d=0;
        if(d<=tolerance && d<nearest) {best=hit;nearest=d;}
      }
      return best || inside;
    }
    function redraw() {
      const key=memoKey(), ink=current.ink, size=inkSize();
      if (lastLayout && lastLayout!==key && notes.has(lastLayout) && JSON.parse(lastLayout)[1]===current.slide.id) {
        message(t("已隔离其他布局的笔迹","Annotations are kept separately for each layout"));
      }
      if(lastLayout!==key) {
        selectedMark=null;
        penCursor();
      }
      lastLayout=key;
      ink.replaceChildren();
      const lines=notes.get(key)?.lines||[];
      const draft=stroke?.edit && stroke.draft;
      const added=stroke && !stroke.edit && (!stroke.shape || stroke.points.length>1);
      for(const line of added?[...lines,stroke]:lines) {
        const path=document.createElementNS(ink.namespaceURI,"path");
        path.setAttribute("d",pathFor(draft && line===selectedMark ? draft : line,size));
        if (line.shape===3) {
          path.setAttribute("fill","currentColor");
          path.classList.add("trr-arrow");
        }
        ink.append(path);
      }
      const selection=draft || selectedMark;
      if (selection) for(const [x,y] of grips(selection,projected(selection,size))) {
        const circle=document.createElementNS(ink.namespaceURI,"circle");
        circle.setAttribute("cx",x);
        circle.setAttribute("cy",y);
        circle.setAttribute("r",6.5/zoom);
        ink.append(circle);
      }
    }
    function editNotes(clear) {
      finish();
      if (!current) return;
      const key=memoKey(), state=notes.get(key);
      if(!state) return;
      if(clear && state.lines.length) revise(key,0,state.lines.length);
      else if(!clear) {
        const last=state.undo.pop();
        if (last) state.lines.splice(last.index,last.count,...last.before);
      }
      selectedMark=null;
      penCursor();
      redraw();
      scheduleMapPreview();
    }
    function point(e) {
      const r=current.ink.getBoundingClientRect();
      return [clamp((e.clientX-r.left)/zoom,0,r.width/zoom),clamp((e.clientY-r.top)/zoom,0,r.height/zoom)];
    }
    function shapeEndpoint(shift) {
      const [x,y]=stroke.points[0], [r,b]=stroke.cursor;
      let dx=r-x, dy=b-y;
      if (shift && stroke.shape===1) {
        const side=Math.max(Math.abs(dx),Math.abs(dy));
        dx=dx<0?-side:side;
        dy=dy<0?-side:side;
      } else if (shift) {
        const unit=Math.PI/4, angle=Math.round(Math.atan2(dy,dx)/unit)*unit;
        const u=Math.cos(angle), v=Math.sin(angle), distance=dx*u+dy*v;
        dx=distance*u;
        dy=distance*v;
      }
      stroke.points.length=1;
      if (dx || dy) stroke.points.push([x+dx,y+dy]);
    }
    function startMark(e) {
      // Prevent a previously focused input from consuming the edit shortcuts.
      focus(show);
      const p=point(e), hit=hitMark(p,e.pointerType==="touch");
      // Only manipulate an already selected mark. Drag from an unselected
      // edge to start another stroke (e.g. arrows sharing a common origin).
      const edit=hit && hit.line===selectedMark ? hit : null;
      const picking=!!(selectedMark || hit);
      if (!edit) deselectMark();
      // Give a click some travel without sacrificing fine edits after selection.
      const slop=edit ? 2 : e.pointerType==="touch"?10:6;
      stroke={shape, pointer:e.pointerId, key:memoKey(), size:inkSize(), points:[p], edit, picking,
        pick:hit?.line, threshold:slop/zoom};
      penCursor(edit?.cursor);
    }
    function updateDraft(p) {
      const {line,grip}=stroke.edit;
      const original=projected(line,stroke.size);
      const [[x,y],[r,b]]=original;
      const {width,height}=current.ink.getBoundingClientRect();
      const w=width/zoom,h=height/zoom;
      let dx=p[0]-stroke.points[0][0],dy=p[1]-stroke.points[0][1];
      let points;
      if (grip<0) {
        dx=clamp(dx,-Math.min(x,r),w-Math.max(x,r));
        dy=clamp(dy,-Math.min(y,b),h-Math.max(y,b));
        points=[[x+dx,y+dy],[r+dx,b+dy]];
      } else {
        const u=line.shape===1?Number(grip===1 || grip===2):grip;
        const v=line.shape===1?Number(grip>=2):grip;
        points=[[x,y],[r,b]];
        points[u][0]=clamp(points[u][0]+dx,0,w);
        points[v][1]=clamp(points[v][1]+dy,0,h);
        const dw=Math.abs(points[0][0]-points[1][0]), dh=Math.abs(points[0][1]-points[1][1]);
        // A degenerate final sample must not erase the last usable preview.
        if ((line.shape===1?Math.min(dw,dh):Math.hypot(dw,dh))*zoom<2) return;
      }
      const moved=points.some(([u,v],i)=>u!==original[i][0] || v!==original[i][1]);
      stroke.draft=moved ? {shape:line.shape,points,size:stroke.size} : null;
    }
    function appendPoint(e) {
      const p=point(e);
      if (stroke.picking) {
        if (Math.hypot(p[0]-stroke.points[0][0],p[1]-stroke.points[0][1])<stroke.threshold) return;
        stroke.picking=false;
      }
      if (stroke.edit) return updateDraft(p);
      if (stroke.shape) {
        stroke.cursor=p;
        shapeEndpoint(e.shiftKey);
      } else if (stroke.points.at(-1).join()!==p.join()) stroke.points.push(p);
    }
    for (const event of ["keydown","keyup"]) show.addEventListener(event,e=>{
      if (e.key==="Shift" && stroke?.cursor) {
        shapeEndpoint(e.shiftKey);
        redraw();
      }
    });
    function finish(e) {
      if (e && stroke && stroke.pointer!==e.pointerId) return;
      if (!current || !stroke) {pan=null;return;}
      if (e?.type==="pointerup" && (!stroke.edit || stroke.key===memoKey())) appendPoint(e);
      const {key,shape,points,edit,draft}=stroke;
      if (stroke.picking) {
        if (e?.type==="pointerup") selectedMark=stroke.pick;
      } else if (edit) {
        // Commit the visible draft once, even if capture, focus or the layout
        // is lost before pointerup. Escape explicitly discards it in deselectMark.
        if (draft) {
          revise(key,notes.get(key).lines.indexOf(edit.line),1,draft);
          selectedMark=draft;
        }
      } else if (points.length>1 || (!shape && e?.type==="pointerup")) {
        revise(key,notes.get(key)?.lines.length || 0,0,{shape,points,size:stroke.size});
      }
      stroke=null;
      penCursor();
      redraw();
      scheduleMapPreview();
    }
    // Viewport-only light. Each movement ages from its own timestamp;
    // pointerup ends input, never restarts the clock or freezes the curve.
    const lifetime=1800, bright=300, traces=[];
    let beam=null, lightFrame=null;
    function paintTrace(ctx,points,now) {
      // Adjacent quadratic arcs meet at their midpoints. Batch neighbouring
      // arcs of similar age so a fast sweep needs only a few strokes.
      let start=points[0], path=null, lastT=0;
      const first=points[0], end=points.at(-1);
      function cap(p,outward,r) {
        ctx.beginPath();
        ctx.arc(p.x,p.y,r,outward-Math.PI/2,outward+Math.PI/2);
        ctx.fill();
      }
      function paint(final=false) {
        const u=clamp((now-lastT-bright)/(lifetime-bright),0,1);
        const intensity=1-u*u*(3-2*u);
        if (!intensity) return;
        const size=(.36+.64*Math.sqrt(intensity))*clamp(innerWidth/1024,.78,1);
        ctx.globalAlpha=intensity;
        // Only the outside of a stroke gets a cap. Age bands meet flush:
        // rounding every join creates bright beads, but rounding none slices
        // off both the core and halo as soon as the first band starts to fade.
        const initial=lastT===points[1].time;
        const tip=initial ? first : end, neighbour=initial ? points[1] : points.at(-2);
        const outward=initial!==final ? Math.atan2(tip.y-neighbour.y,tip.x-neighbour.x) : null;
        ctx.lineCap=initial && final ? "round" : "butt";
        for (const [width,color] of lightBands) {
          ctx.lineWidth=width*size;
          ctx.strokeStyle=color;
          ctx.stroke(path);
          if (outward!==null) {
            ctx.fillStyle=color;
            cap(tip,outward,ctx.lineWidth/2);
          }
        }
      }
      for(let i=1;i<points.length;i++) {
        const a=points[i-1], b=points[i];
        if (!path || (b.time-lastT>35 && now-lastT>bright)) {
          if (path) paint();
          lastT=b.time;
          path=new Path2D();
          path.moveTo(start.x,start.y);
        }
        start=i===points.length-1 ? b : {x:(a.x+b.x)/2,y:(a.y+b.y)/2};
        path.quadraticCurveTo(a.x,a.y,start.x,start.y);
      }
      if (path) paint(true);
    }
    const lightBands=[
      // A feathered outer glow around the same narrow, high-contrast core.
      [26,"#ff152303"],[24,"#ff152304"],[22,"#ff152306"],[20,"#ff152308"],
      [18,"#ff15230b"],[16,"#ff15230f"],[14,"#ff152316"],[12,"#ff15231e"],
      [10,"#ff10262b"],[8,"#ff102639"],
      [7,"#e70523"],[5,"#ff2424"],[2,"#fff2bc"]
    ];
    function drawTail() {
      lightFrame=null;
      const now=performance.now();
      for (let i=traces.length-1;i>=0;i--) {
        const points=traces[i];
        while (points.length>1 && now-points[1].time>=lifetime) points.shift();
        if (points.length<2) traces.splice(i,1);
      }
      if (!traces.length) {
        trail.width=0;
        return;
      }
      const w=innerWidth,h=innerHeight;
      const scale=Math.min(devicePixelRatio,2,Math.sqrt(6000000/(w*h)));
      if (trail.width!==Math.round(w*scale) || trail.height!==Math.round(h*scale)) {
        trail.width=Math.round(w*scale);
        trail.height=Math.round(h*scale);
      }
      const ctx=trail.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(trail.width/w,0,0,trail.height/h,0,0);
      ctx.clearRect(0,0,w,h);
      ctx.lineJoin="round";
      for (const points of traces) paintTrace(ctx,points,now);
      lightFrame=requestAnimationFrame(drawTail);
    }
    function endBeam() {
      if (!beam) return;
      const pointer=beam.pointer;
      beam=null;
      laser.classList.remove("trr-pressed");
      if (stage.hasPointerCapture(pointer)) stage.releasePointerCapture(pointer);
    }
    function clearLaser() {
      endBeam();
      if (lightFrame!==null) cancelAnimationFrame(lightFrame);
      lightFrame=null;
      traces.length=0;
      if (trail.width) trail.width=0;
    }
    function sampleTail({clientX:x,clientY:y,timeStamp}) {
      const last=beam.points.at(-1);
      if (Math.hypot(x-last.x,y-last.y)<1) return;
      const now=performance.now();
      const time=timeStamp>0 && timeStamp<=now ? Math.max(last.time,timeStamp) : now;
      // A pause makes the last endpoint final. Never use it to round a
      // later turn or give the preceding segment a fresh timestamp.
      if (time-last.time>100) beam.points=[last];
      const points=beam.points;
      if (points.length===1) {
        if(traces.length>=32) traces.shift();
        traces.push(points);
      }
      points.push({x,y,time});
      // Bound very high rate pen input even between animation frames.
      if (points.length>1024) points.shift();
      if (lightFrame===null) lightFrame=requestAnimationFrame(drawTail);
    }
    function aim(e) {
      const x=e.clientX, y=e.clientY;
      laser.style.left=x+"px";
      laser.style.top=y+"px";
      if (!beam || reducedMotion.matches) return;
      for (const point of e.getCoalescedEvents?.() || []) sampleTail(point);
      sampleTail(e);
    }
    reducedMotion.addEventListener("change",clearLaser);
    stage.addEventListener("scroll",clearLaser);
    stage.addEventListener("pointerdown",e=>{
      if(!current||e.button!==0||!e.isPrimary) return;
      stopReveal();
      if (tool==="laser") {
        if (beam || pending || e.target.closest("button,a,input,select,textarea,.trr-model-view")) return;
        beam={pointer:e.pointerId,points:[{x:e.clientX,y:e.clientY,time:performance.now()}]};
        aim(e);
        laser.classList.add("trr-pressed");
      } else if (tool==="pen") {
        if(pending || stroke) return;
        finish();
        startMark(e);
      } else if (zoom>1 && !e.target.closest("button,a,input,select,.trr-model-view,.trr-table")) {
        pan=[e.clientX+stage.scrollLeft,e.clientY+stage.scrollTop];
      } else return;
      stage.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    show.addEventListener("pointermove",e=>{
      if (tool==="laser" && e.isPrimary && (!beam || e.pointerId===beam.pointer)) {
        if (beam && e.buttons===0) endBeam();
        aim(e);
      }
      if (stroke?.pointer===e.pointerId) {
        if (e.buttons!==0 || !stroke.edit) appendPoint(e);
        if (e.buttons===0) finish(e);
        else redraw();
      } else if (tool==="pen" && current?.ink && !stroke && e.target.closest(".trr-stage") && e.pointerType==="mouse") {
        const hit=hitMark(point(e),false);
        penCursor(hit?.cursor,hit?.target);
      } else if (pan) {
        if (!e.buttons) pan=null;
        else {stage.scrollLeft=pan[0]-e.clientX; stage.scrollTop=pan[1]-e.clientY;}
      } else if (zoom>1 && !tool && e.pointerType==="mouse" && e.target.closest(".trr-page") && !e.target.closest(".trr-model")) {
        const r=stage.getBoundingClientRect();
        const speed=(v,sz)=>v<28?v-28:v>sz-28?v-sz+28:0;
        stage.scrollBy(speed(e.clientX-r.left,r.width),speed(e.clientY-r.top,r.height));
      }
    });
    stage.addEventListener("pointerleave",()=>{if(!stroke) penCursor();});
    for(const event of ["pointerup","pointercancel","lostpointercapture"]) stage.addEventListener(event,e=>{
      if (e.type==="lostpointercapture" && e.target!==stage && stage.hasPointerCapture(e.pointerId)) return;
      if (beam?.pointer===e.pointerId) {
        if(e.type==="pointercancel") clearLaser();
        else {
          if (e.type==="pointerup") aim(e);
          endBeam();
        }
      }
      finish(e);
    });
    window.addEventListener("blur",()=>{clearLaser();finish();});
    // Use only the live page's geometry and decoded assets. A second slide DOM
    // would duplicate controls, IDs, model viewers and resource lifetimes.
    const map=button("minimap","",e=>{
      if (!e.detail && !map.hidden) stage.scrollTo((stage.scrollWidth-stage.clientWidth)/2,
        (stage.scrollHeight-stage.clientHeight)/2);
    },"trr-map");
    const lens=box("trr-lens"), miniature=node("canvas");
    miniature.setAttribute("aria-hidden","true");
    miniature.width=0;
    map.append(miniature,lens);
    map.hidden=true;
    show.append(map);
    let mapDrag=null, mapFrame=null;
    function hideMap() {
      stopMapDrag();
      if(document.activeElement===map) focus(show);
      map.hidden=true;
      cancelAnimationFrame(mapFrame);
      mapFrame=null;
      miniature.width=0;
      mapSize.disconnect();
      mapChanges.disconnect();
    }
    function scheduleMapPreview() {
      if (!map.hidden && mapFrame===null) mapFrame=requestAnimationFrame(paintMap);
    }
    const mapSize=new ResizeObserver(scheduleMapPreview);
    const mapChanges=new MutationObserver(scheduleMapPreview);
    window.addEventListener("trr-theme-settled",()=>{
      if (!show.hidden && !map.hidden) scheduleMapPreview();
    });
    function paintMap() {
      mapFrame=null;
      if (map.hidden || !current?.el) return;
      const view=stage.getBoundingClientRect(), page=current.el.getBoundingClientRect();
      const w=stage.scrollWidth, h=stage.scrollHeight;
      if (!w || !h || !view.height) return;
      // The body can extend well past one screen, especially on a phone.
      // Fit the entire scroll surface and keep the footer unobstructed.
      const scale=Math.min(clamp(view.width*.215,260,340)/w,view.width*.36/w,view.height*.32/h);
      const width=Math.max(24,w*scale), height=Math.max(24,h*scale);
      const owner=show.getBoundingClientRect();
      Object.assign(map.style,{right:owner.right-view.right+8+"px",bottom:owner.bottom-view.bottom+8+"px",
        width:width+"px",height:height+"px"});
      name(map,t("缩放定位：拖动或方向键平移，回车居中","Zoom navigator: drag or use arrow keys to pan, Enter to center"));
      mapUpdate();
      const dpr=clamp(devicePixelRatio,2,3);
      miniature.width=Math.round(width*dpr);
      miniature.height=Math.round(height*dpr);
      const ctx=miniature.getContext("2d");
      if (!ctx) return;
      ctx.scale(miniature.width*zoom/w,miniature.height*zoom/h);
      ctx.fillStyle=getComputedStyle(show).backgroundColor;
      ctx.fillRect(0,0,w/zoom,h/zoom);
      const x=r=>(r.left-page.left)/zoom, y=r=>(r.top-page.top)/zoom;
      const range=document.createRange();
      // Ask layout for actual line breaks instead of wrapping at mini scale.
      function textLines(text,style) {
        const value=text.data;
        if (!value.trim()) return;
        ctx.fillStyle=style.color;
        ctx.font=style.fontWeight+" "+style.fontSize+" "+style.fontFamily;
        ctx.textBaseline="middle";
        for(let i=0;i<value.length;) {
          range.setStart(text,i);
          let lo=i+1,hi=value.length;
          while(lo<hi) {
            const mid=Math.ceil((lo+hi)/2);
            range.setEnd(text,mid);
            if(range.getClientRects().length>1) hi=mid-1;
            else lo=mid;
          }
          range.setEnd(text,lo);
          const r=range.getBoundingClientRect();
          if(r.width) ctx.fillText(value.slice(i,lo),x(r),y(r)+r.height/(2*zoom),r.width/zoom);
          i=lo;
        }
      }
      function paint(el) {
        const r=el.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const style=getComputedStyle(el);
        const left=x(r),top=y(r),width=r.width/zoom,height=r.height/zoom;
        ctx.save();
        ctx.fillStyle=style.backgroundColor;
        ctx.fillRect(left,top,width,height);
        if (el.matches(".trr-table,.trr-strip")) {
          ctx.beginPath();
          ctx.rect(left,top,width,height);
          ctx.clip();
        }
        if (el.matches("img") && el.naturalWidth && el.naturalHeight) {
          const fit=Math.min(width/el.naturalWidth,height/el.naturalHeight);
          const a=el.naturalWidth*fit,b=el.naturalHeight*fit;
          const [u,v]=style.objectPosition.split(" ").map(part=>parseFloat(part)/100);
          ctx.drawImage(el,left+(width-a)*u,top+(height-b)*v,a,b);
        } else if (el.matches(".trr-model-view")) {
          // Same offline static trace as the compact viewer, never a new GPU context.
          ctx.drawImage(el.querySelector(".trr-preview"),left,top,width,height);
        } else if (el===current.ink) {
          ctx.translate(left,top);
          for(const path of el.querySelectorAll(":scope > path")) {
            const s=getComputedStyle(path), line=new Path2D(path.getAttribute("d"));
            if (s.fill!=="none") {ctx.fillStyle=s.fill;ctx.fill(line);}
            if (s.stroke!=="none") {ctx.strokeStyle=s.stroke;ctx.lineWidth=parseFloat(s.strokeWidth);ctx.stroke(line);}
          }
        } else {
          for(const child of el.childNodes) {
            if(child.nodeType===Node.TEXT_NODE) textLines(child,style);
            else if(child.nodeType===Node.ELEMENT_NODE) paint(child);
          }
        }
        ctx.restore();
      }
      paint(current.el);
    }
    function mapUpdate() {
      if (map.hidden || !stage.scrollWidth || !stage.scrollHeight) return;
      lens.style.width=100*stage.clientWidth/stage.scrollWidth+"%";
      lens.style.height=100*stage.clientHeight/stage.scrollHeight+"%";
      lens.style.left=100*stage.scrollLeft/stage.scrollWidth+"%";
      lens.style.top=100*stage.scrollTop/stage.scrollHeight+"%";
    }
    function stopMapDrag(e) {
      if (!mapDrag || (e?.pointerId!=null && mapDrag.id!==e.pointerId)) return;
      const id=mapDrag.id;
      mapDrag=null;
      delete map.dataset.dragging;
      if (map.hasPointerCapture(id)) map.releasePointerCapture(id);
    }
    function panMap(e) {
      if (mapDrag?.id!==e.pointerId) return;
      // Clicking inside a large lens should still aim at that point. Preserve
      // the exact grab offset instead as soon as a drag is recognized.
      if (mapDrag.grab) {
        if (Math.hypot(e.clientX-mapDrag.x,e.clientY-mapDrag.y)<3) {
          if (e.type!=="pointerup") return;
          mapDrag.dx=stage.clientWidth/2;
          mapDrag.dy=stage.clientHeight/2;
        }
        mapDrag.grab=false;
      }
      const r=map.getBoundingClientRect();
      stage.scrollTo((e.clientX-r.left)*stage.scrollWidth/r.width-mapDrag.dx,
                     (e.clientY-r.top)*stage.scrollHeight/r.height-mapDrag.dy);
      mapUpdate();
    }
    map.addEventListener("pointerdown",e=>{
      if (!e.isPrimary || e.button!==0 || mapDrag || map.hidden) return;
      e.preventDefault();
      focus(show);
      const r=map.getBoundingClientRect();
      mapDrag={id:e.pointerId,grab:e.target===lens,x:e.clientX,y:e.clientY,
        dx:e.target===lens?(e.clientX-r.left)*stage.scrollWidth/r.width-stage.scrollLeft:stage.clientWidth/2,
        dy:e.target===lens?(e.clientY-r.top)*stage.scrollHeight/r.height-stage.scrollTop:stage.clientHeight/2};
      map.dataset.dragging="";
      map.setPointerCapture(e.pointerId);
      panMap(e);
    });
    map.addEventListener("pointermove",e=>e.buttons?panMap(e):stopMapDrag(e));
    map.addEventListener("pointerup",e=>{panMap(e);stopMapDrag(e);});
    for (const event of ["pointercancel","lostpointercapture"]) map.addEventListener(event,stopMapDrag);
    window.addEventListener("blur",stopMapDrag);
    map.addEventListener("keydown",e=>{
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key===" " || e.key==="Enter") {
        e.preventDefault();
        if (!e.repeat) map.click();
        return;
      }
      const step={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
      if (!step) return;
      e.preventDefault();
      stage.scrollBy(step[0]*stage.clientWidth/4,step[1]*stage.clientHeight/4);
    });
    stage.addEventListener("scroll",mapUpdate);
    stage.addEventListener("scroll",e=>{if (e.target!==stage) scheduleMapPreview();},true);
    function changeZoom(value,e) {
      const r=stage.getBoundingClientRect();
      const x=e?e.clientX-r.left:r.width/2,y=e?e.clientY-r.top:r.height/2;
      const before=zoom;
      const left=stage.scrollLeft, top=stage.scrollTop;
      const percent=clamp(Math.round(value*100),100,500);
      zoom=percent/100;
      if (zoom!==before) {
        stopReveal();
        clearLaser();
        if (selectedMark) redraw(); // screen-sized handles at every zoom
      }
      if (current) current.el.style.transform="scale("+zoom+")";
      show.classList.toggle("trr-zoomed",zoom>1);
      const bar=show.querySelector(".trr-zoom-bar"), range=bar.querySelector(".trr-zoom-range");
      range.value=String(percent);
      range.setAttribute("aria-valuetext",percent+"%");
      bar.querySelector(".trr-zoom-value").value=percent+"%";
      bar.querySelector('[data-trr-action="zoom-out"]').disabled=zoom===1;
      bar.querySelector('[data-trr-action="zoom-in"]').disabled=zoom===5;
      // Scaling down can clamp scroll offsets during reflow. Use the old
      // offsets to keep the same content at the cursor or viewport center.
      stage.scrollLeft=zoom===1?0:(x+left)*zoom/before-x;
      stage.scrollTop=zoom===1?0:(y+top)*zoom/before-y;
      if (zoom===1 || !current?.el) {
        if (!map.hidden) hideMap();
        return;
      }
      if (map.hidden) {
        map.hidden=false;
        mapSize.observe(stage);
        mapSize.observe(current.el);
        mapChanges.observe(root,{attributes:true,attributeFilter:["data-theme"]});
        for(const card of current.gallery) mapChanges.observe(card.el,{attributes:true,attributeFilter:["class","data-runtime"]});
      }
      scheduleMapPreview();
      mapUpdate();
    }

    function resize() {
      if(show.hidden || !current) return;
      clearLaser();
      finish();
      requestAnimationFrame(()=>{
        if(show.hidden || !current) return;
        // A compact header may remove the focused control from the layout.
        const active=document.activeElement;
        if(active===document.body || (show.contains(active) && !active.getClientRects().length)) focus(show);
        current.gallery.forEach(card=>card.resize?.());
        redraw();
        scheduleMapPreview();
        mapUpdate();
      });
    }
    function refresh() {
      launchers();
      if (show.hidden) return;
      const id = pending?.slide.id || current?.slide.id || deck.slides[0];
      // Repaint the requested page, not a new visit in the old deck. The pending
      // transaction owns any history push/pop or deck change until first frame.
      const {mode,selected}=pending?.navigation || {mode:"reload",selected:deck};
      const active=document.activeElement;
      const langFocus=header.contains(active) && active.dataset.trrAction==="language";
      const visible=!picker.hidden;
      renderControls();
      select(id,mode,selected);
      if (visible) togglePicker(true);
      // Controls are translated synchronously. Restore keyboard focus here,
      // not when the slide finishes decoding and the user may have moved on.
      if (langFocus) {
        const match=Array.from(header.querySelectorAll('[data-trr-action="language"]'))
          .find(el=>el.dataset.trrLang===active.dataset.trrLang && el.getClientRects().length);
        focus(match || show);
      }
    }
    window.addEventListener("resize",resize);
    compact.addEventListener("change",refresh);
    window.addEventListener("taffish-language-changed",refresh);
    // Pointer navigation should not inherit a keyboard outline from the previous
    // control. Leave real keyboard activation (detail === 0) and aria-current alone.
    const jumps=new Set(["chapter","segment","agenda","case","back","prev","next","thumbnail","hide-picker"]);
    show.addEventListener("click",e=>{
      if (!e.detail || show.hidden || (!editorial && !picker.hidden)) return;
      // WebKit may have left focus outside the dialog when a button was clicked.
      if (jumps.has(e.target.closest("button")?.dataset.trrAction)) {
        focus(show);
        // A blurred select-on-focus input can leave a stale selection in WebKit.
        if (!getSelection()?.isCollapsed) getSelection()?.removeAllRanges();
      } else if (!show.contains(document.activeElement)) focus(show);
    });
    show.addEventListener("pointerdown",e=>{
      browserExitUntil=layerEscUntil=-Infinity;
      escReleased=false;
      navKeyboard=false;
      if(editorial && !e.target.closest('.trr-view-options,[data-trr-action="options"]') && tools && !tools.querySelector(".trr-view-options").hidden) {
        tools.querySelector('[data-trr-action="options"]').click();
      }
      if (!editorial && compact.matches && !e.target.closest(".trr-header")) {
        tools.hidden=true;
        header.querySelector('[data-trr-action="tools"]').setAttribute("aria-expanded","false");
      }
    },true);
    const editing=target=>target.isContentEditable || target.closest("select,input,textarea");
    show.addEventListener("keydown",e=>{
      if(e.key!=="Escape") browserExitUntil=layerEscUntil=-Infinity;
      escReleased=false;
      if (e.key!=="Tab" || e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (tool==="pen" && picker.hidden && !show.querySelector(".trr-view-options:not([hidden])") && !editing(e.target)) {
        e.preventDefault();
        if (stroke || e.repeat) return;
        deselectMark();
        const shapes=header.querySelectorAll("[data-shape]");
        shape=(shape+(e.shiftKey?-1:1)+shapes.length)%shapes.length;
        updateTool();
        if (e.target.closest(".trr-drawbar")) focus(shapes[shape]);
        return;
      }
      navKeyboard=true;
      const region=(picker.hidden||editorial)?show:picker;
      const stops=Array.from(region.querySelectorAll("button,select,input,a[href],[tabindex='0']"))
        .filter(el=>el.tabIndex>=0 && !el.disabled && !el.closest("[inert]") && el.getClientRects().length);
      if (!stops.length) return;
      // Explicit traversal also covers WebKit's default "Tab only to text boxes" setting.
      const index=stops.indexOf(chapters.contains(e.target) ? chapters.querySelector('[tabindex="0"]') : e.target);
      const next=index<0 ? (e.shiftKey?stops.length-1:0) :
        (index+(e.shiftKey?-1:1)+stops.length)%stops.length;
      e.preventDefault();
      stops[next].focus();
    },true);
    show.addEventListener("keydown",e=>{
      if (show.hidden || e.defaultPrevented || e.isComposing || e.altKey) return;
      const k=e.key.toLowerCase();
      if (e.metaKey || e.ctrlKey) {
        if (k==="z" && !e.shiftKey && current && picker.hidden && !editing(e.target) && notes.get(memoKey())?.undo.length) {
          e.preventDefault();
          if (!e.repeat) editNotes(false);
        }
        return;
      }
      if(k==="escape") {
        e.preventDefault();
        if (e.repeat) return;
        if (!document.fullscreenElement && performance.now()<=browserExitUntil) {
          browserExitUntil = -Infinity;
          return;
        }
        if (dismissLayer()) {
          // The browser can dispatch keydown after native exit but before
          // fullscreenchange. Do not close a second layer on that notification.
          if (!document.fullscreenElement) fullscreenReported = false;
          else if (document.fullscreenElement === show) layerEscUntil = performance.now()+250;
        } else leave();
        return;
      }
      if(editing(e.target)) return;
      if ((k==="delete" || k==="backspace") && selectedMark && picker.hidden && !stroke) {
        e.preventDefault();
        const key=memoKey();
        const index=notes.get(key)?.lines.indexOf(selectedMark);
        if (index>=0) revise(key,index,1);
        deselectMark();
        scheduleMapPreview();
        return;
      }
      if (e.target.closest(".trr-segments button")) {
        const segments=Array.from(chapters.querySelectorAll("[data-page]"));
        const i=segments.indexOf(e.target);
        const next={arrowleft:i-1,arrowright:i+1,arrowup:i-1,arrowdown:i+1,home:0,end:segments.length-1}[k];
        if (Number.isInteger(next)) {
          e.preventDefault();
          const target=segments[clamp(next,0,segments.length-1)];
          focus(target);
          target.scrollIntoView({block:"nearest",inline:"nearest",behavior:"instant"});
          return;
        }
        if (k==="enter" || k===" ") {
          e.preventDefault();
          if (!e.repeat) {
            focus(show);
            select(e.target.dataset.page);
          }
          return;
        }
      }
      if(k==="g") {e.preventDefault();togglePicker();return;}
      if(editorial && picker.contains(e.target)) {
        const tiles=Array.from(picker.querySelectorAll("[data-page]"));
        const i=tiles.indexOf(e.target);
        const next={arrowleft:i-1,arrowright:i+1,arrowup:i-1,arrowdown:i+1,home:0,end:tiles.length-1}[k];
        if(Number.isInteger(next)) {
          e.preventDefault();
          tiles[clamp(next,0,tiles.length-1)]?.focus();
        }
        return;
      }
      if((!picker.hidden && !editorial) || !current || (navKeyboard && k===" " && e.target.closest("button,a"))) return;
      if (e.target.closest(".trr-table") && [" ","arrowup","arrowdown","arrowleft","arrowright","home","end","pageup","pagedown"].includes(k)) return;
      if (["home","end","pageup","pagedown","arrowleft","arrowup","arrowright","arrowdown"].includes(k)) {
        navKeyboard=false;
        focus(show);
      }
      switch(k) {
        case " ": step(e.shiftKey?-1:1); break;
        case "arrowleft": case "arrowup": case "pageup": step(-1); break;
        case "arrowright": case "arrowdown": case "pagedown": step(1); break;
        case "home": select(deck.slides[0]);break;
        case "end": select(deck.slides.at(-1));break;
        case "l": case "q": if(!e.repeat) changeTool("laser");break;
        case "p": case "w": if(!e.repeat) changeTool("pen");break;
        case "z": if(!e.repeat) editNotes(false);break;
        case "x": if(!e.repeat) editNotes(true);break;
        case "+": case "=": changeZoom(zoom*1.25);break;
        case "-": changeZoom(zoom/1.25);break;
        case "0": changeZoom(1);break;
        default:return;
      }
      e.preventDefault();
    });
    stage.addEventListener("wheel",e=>{
      if (!current || e.ctrlKey || !e.deltaY || Math.abs(e.deltaX)>Math.abs(e.deltaY)) return;
      if (e.target.closest(".trr-model,.trr-table,select,input")) return;
      if (e.altKey) {
        e.preventDefault();
        changeZoom((e.deltaY<0)!==reverseWheel?zoom*1.25:zoom/1.25,e);
        return;
      }
      if(zoom>1 || tool==="pen") return;
      const now=performance.now();
      const continued=now-lastWheel<160;
      lastWheel=now;
      const forward=e.deltaY>0;
      if (forward ? stage.scrollTop+stage.clientHeight<stage.scrollHeight-1 : stage.scrollTop>1) return;
      e.preventDefault();
      if (!continued && !pending) step(forward?1:-1);
    },{passive:false});
    launchers();
  }
  if (document.readyState==="loading") document.addEventListener("DOMContentLoaded",setup);
  else setup();
})();
