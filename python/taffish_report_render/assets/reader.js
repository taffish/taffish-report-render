/* Schema 0.2 reader helpers. Images and alternative texts follow the same
 * language in body, image viewer and every consumer of TrrReader.image. */
(function () {
  "use strict";
  const root = document.documentElement;
  const scheme = window.matchMedia("(prefers-color-scheme: dark)");
  const variants = new WeakMap();
  const modeKey = "taffish-report-theme-mode";
  const session = window.trrReaderSession || {};
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const modes = ["light", "dark", "system"];
  const resolve = mode => mode === "system" ? (scheme.matches ? "dark" : "light") : mode;
  // This script runs in <head>. Resolve the saved or inherited mode before
  // the body paints, without animating a light frame on a dark display.
  let saved;
  try { saved = sessionStorage.getItem(modeKey); } catch (_) {}
  const initial = [session.theme, saved, root.dataset.themeMode].find(m => modes.includes(m)) || "light";
  root.dataset.themeMode = initial;
  root.dataset.theme = resolve(initial);
  let settling, readingFade, themeRevision = 0;
  const lang = () => root.dataset.lang;
  const text = (en, zh) => lang() === "zh" ? zh : en;
  let mobileShelf;

  const pinnable = size => size <= innerHeight * .38;
  function offset() {
    if (!mobileShelf || !mobileShelf.stacked.matches) return 0;
    const size = mobileShelf.shelf.offsetHeight;
    return pinnable(size) ? size : 0;
  }

  function settled() {
    ++themeRevision;
    clearTimeout(settling);
    root.removeAttribute("data-theme-changing");
    window.dispatchEvent(new CustomEvent("trr-theme-settled"));
  }
  function theme(mode, remember = true) {
    if (!modes.includes(mode)) return;
    const next = resolve(mode);
    const animate = next !== root.dataset.theme && !reduced.matches && document.body && !matchMedia("print").matches;
    if (animate) {
      // Only enable palette transitions for the duration of this change.
      // Rapid reversals interpolate from the current colors, not a queue.
      root.setAttribute("data-theme-changing", "");
      clearTimeout(settling);
      const revision = ++themeRevision;
      // A busy compositor can start the transition a few frames late. Wait
      // for actual backdrop animations, without scanning every table cell.
      const done = () => { if (revision === themeRevision) settled(); };
      requestAnimationFrame(() => {
        if (revision !== themeRevision) return;
        const targets = [document.body, document.querySelector(".trr-show:not([hidden])")];
        const fades = targets.flatMap(el => el?.getAnimations?.() || [])
          .filter(a => a.transitionProperty === "background-color");
        if (fades.length) Promise.allSettled(fades.map(a => a.finished)).then(() => requestAnimationFrame(done));
      });
      settling = setTimeout(done, 650);
    }
    root.dataset.themeMode = mode;
    root.dataset.theme = next;
    document.querySelectorAll("[data-trr-mode]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.trrMode === mode));
      if (button.dataset.trrMode === "system" && button.closest(".trr-reader-shelf")) {
        // A system preference, including one restored from the presentation,
        // must remain visible even when it is not the report's default.
        button.hidden = button.parentElement.dataset.trrTheme !== "system" && mode !== "system";
      }
    });
    if (remember) {
      try { sessionStorage.setItem(modeKey, mode); } catch (_) { /* file: storage may be disabled */ }
    }
    window.dispatchEvent(new CustomEvent("trr-theme-changed", {detail: root.dataset.theme}));
  }

  function image(id, language = lang()) {
    const card = document.getElementById(id);
    if (!card) return "";
    const img = card.querySelector("img");
    if (!img) return "";
    if (!variants.has(card)) {
      const original = img.getAttribute("src");
      if (!original) return ""; // document pool still being hydrated
      variants.set(card, {original, sources: JSON.parse(card.dataset.trrImages || "{}")});
    }
    const {original, sources} = variants.get(card);
    return sources[language] || original;
  }

  function localize() {
    document.querySelectorAll(".trr-reader-shelf [data-trr-mode]").forEach(button => {
      button.title = button.querySelector('[data-i18n-lang="' + lang() + '"]')?.textContent || "";
    });
    const back = document.querySelector(".trr-reader-slot ~ [data-trr-return]");
    if (back) back.title = text("Return to reading", "返回读点");
    document.querySelectorAll("figure[data-trr-images]").forEach(card => {
      const img = card.querySelector("img");
      const src = image(card.id);
      if (!src) return;
      if (src !== img.getAttribute("src")) img.src = src;
      img.alt = JSON.parse(card.dataset.trrAlt)[lang()] || "";
      const button = card.querySelector(".plot-image-button");
      if (button) button.setAttribute("aria-label", img.alt);
      const raw = card.querySelector(".plot-links a");
      if (raw) {
        const path = JSON.parse(card.dataset.trrPaths)[lang()];
        if (path) raw.href = path;
      }
    });
    document.querySelectorAll(".report-main [data-table-search]").forEach(input => {
      input.placeholder = text("Filter rows…", "过滤行…");
    });
  }

  function language(code) {
    if (code === lang()) return;
    const menu = document.querySelector(".language-switch select[data-trr-language]");
    if (menu) {
      if (!Array.from(menu.options).some(option => option.value === code)) return;
      menu.value = code;
      menu.dispatchEvent(new Event("change", {bubbles:true}));
      return;
    }
    const button = Array.from(document.querySelectorAll(".language-switch [data-lang-toggle]"))
      .find(b => b.dataset.langToggle === code);
    if (button) button.click();
  }

  // Reassemble one detail only after activation. Never read unrelated chunks
  // or execute in the parent's document during ordinary new-window navigation.
  async function detail(entry) {
    if (!window.crypto || !window.crypto.subtle || !entry.parts || !entry.parts.length ||
        !Number.isSafeInteger(entry.bytes) || entry.bytes < 1 || entry.bytes > 100000000) {
      throw new Error("Invalid detail or SHA-256 verification unavailable");
    }
    async function verify(data, expected) {
      const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
      const hex = Array.from(sum, b => b.toString(16).padStart(2, "0")).join("");
      if (hex !== expected) throw new Error("Detail digest mismatch");
    }
    const bytes = new Uint8Array(entry.bytes);
    const cache = new Map();
    let offset = 0;
    for (const sha of entry.parts) {
      if (!/^[a-f0-9]{64}$/.test(sha)) throw new Error("Invalid block id");
      if (!cache.has(sha)) {
        const matches = document.querySelectorAll('[data-trr-block="' + sha + '"]');
        if (matches.length !== 1) throw new Error("Missing or duplicate detail block");
        const binary = atob(matches[0].textContent);
        if (binary.length > bytes.length - offset) throw new Error("Oversize detail block");
        const chunk = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) chunk[i] = binary.charCodeAt(i);
        await verify(chunk, sha);
        cache.set(sha, chunk);
      }
      bytes.set(cache.get(sha), offset);
      offset += cache.get(sha).length;
    }
    if (offset !== entry.bytes) throw new Error("Detail size mismatch");
    await verify(bytes, entry.sha256);
    return new TextDecoder("utf-8", {fatal: true, ignoreBOM: true}).decode(bytes);
  }

  function navigation() {
    const stack = [];
    const back = document.querySelector("[data-trr-return]");
    if (!back) return;
    document.addEventListener("click", event => {
      const link = event.target.closest("[data-trr-jump]");
      if (!link || event.defaultPrevented || event.button || event.metaKey || event.altKey ||
          event.ctrlKey || event.shiftKey) return;
      const target = document.getElementById(link.hash.slice(1));
      if (!target) return;
      stack.push({link, hash: location.hash, y: link.getBoundingClientRect().top});
      back.hidden = false;
      if (target.tagName === "DETAILS") target.open = true;
      if (link.hasAttribute("data-trr-material")) {
        const files = target.querySelector(".trr-sources");
        if (files) files.open = true;
      }
      if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
      target.focus({preventScroll: true});
    });
    back.addEventListener("click", () => {
      const state = stack.pop();
      back.hidden = stack.length === 0;
      if (!state) return;
      try { history.replaceState(null, "", location.href.split("#")[0] + state.hash); } catch (_) {}
      state.link.focus({preventScroll: true});
      window.scrollBy({top: state.link.getBoundingClientRect().top - state.y, behavior: "instant"});
    });
  }

  async function copy(button) {
    const row = button.closest("li");
    const code = row.querySelector("code");
    const status = row.querySelector('[role="status"]');
    try {
      await navigator.clipboard.writeText(code.textContent);
      status.textContent = text("Copied", "已复制");
    } catch (_) {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent = text("Path selected; copy manually.", "路径已选中，请手动复制。");
    }
  }

  // Keep ONE set of controls: the language and deck handlers keep their native
  // button identity. A placeholder stops mobile pinning moving the document.
  function editorialShelf(tools) {
    const sidebar = tools.closest(".report-sidebar");
    const language = sidebar.querySelector(".language-switch");
    const slot = document.createElement("div");
    const shelf = document.createElement("div");
    const preferences = document.createElement("div");
    slot.className = "trr-reader-slot";
    shelf.className = "trr-reader-shelf";
    preferences.className = "trr-reader-preferences";
    language.before(slot);
    preferences.append(language, tools);
    shelf.append(preferences);
    slot.append(shelf);
    const stacked = matchMedia("(max-width: 980px)");
    mobileShelf = {shelf, stacked};
    let last = -1;
    function place() {
      const size = shelf.offsetHeight;
      // In landscape or at high zoom, scrolling away is preferable to
      // permanently obscuring the text with a large tools area.
      const fixed = pinnable(size);
      slot.toggleAttribute("data-static", !fixed);
      const pinned = stacked.matches && fixed && slot.getBoundingClientRect().top < 0;
      if (pinned !== shelf.hasAttribute("data-pinned")) {
        slot.style.height = pinned ? size + "px" : "";
        shelf.toggleAttribute("data-pinned", pinned);
      }
      const reserve = fixed ? size : 0;
      if (reserve !== last) {
        root.style.setProperty("--reader-offset", reserve + "px");
        last = reserve;
      }
    }
    // Reserve space for deep links even before scrolling pins the controls.
    place();
    // Pinning can change the shelf's own width. Never feed a layout write
    // back to its observer in the same delivery cycle.
    if (window.ResizeObserver) {
      let scheduled = false;
      new ResizeObserver(() => {
        if (!scheduled) requestAnimationFrame(() => { scheduled = false; place(); });
        scheduled = true;
      }).observe(shelf);
    }
    window.addEventListener("resize", place);
    window.addEventListener("scroll", () => { if (stacked.matches) place(); }, {passive: true});
  }

  function init() {
    const tools = document.querySelector(".trr-tools");
    if (!tools) return;
    root.dataset.reading = tools.dataset.trrReading;
    root.dataset.preset = tools.dataset.trrPreset;
    if (root.dataset.preset === "editorial") editorialShelf(tools);
    theme(initial, false);
    tools.querySelectorAll("[data-trr-mode]").forEach(button => {
      button.addEventListener("click", () => theme(button.dataset.trrMode));
    });
    scheme.addEventListener("change", () => {
      if (root.dataset.themeMode === "system") theme("system", false);
    });
    reduced.addEventListener("change", () => {
      if (!reduced.matches) return;
      readingFade?.cancel();
      if (root.hasAttribute("data-theme-changing")) settled();
    });
    document.addEventListener("click", event => {
      const button = event.target.closest("[data-trr-copy]");
      if (button) copy(button);
    });
    navigation();
    localize();
    // Soften deliberate language changes and the return to a cited passage.
    // Never animate the long document, the initial translation or a scroll.
    function reveal(element) {
      readingFade?.cancel();
      if (!element?.animate || reduced.matches || root.dataset.presenting === "true" || matchMedia("print").matches) return;
      readingFade = element.animate([{opacity:.78}, {opacity:1}],
        {id:"trr-reader-enter", duration:160, easing:"ease-out"});
    }
    window.addEventListener("beforeprint", () => readingFade?.cancel());
    let previousLanguage;
    window.addEventListener("taffish-language-changed", () => {
      const group = document.querySelector(".language-switch");
      const label = text("Language", "语言");
      group.setAttribute("aria-label", label);
      group.querySelector("select")?.setAttribute("aria-label", label);
      const previous = previousLanguage;
      previousLanguage = lang();
      if (!previous || previous === lang() || root.dataset.presenting === "true") return;
      const center = document.elementFromPoint(innerWidth*.6, innerHeight*.42);
      const section = center?.closest(".section,.hero,.trr-roadmap");
      // Keep the feedback local, including a mobile shelf above the first heading.
      const el = center?.closest(".card,.plot-card,.table-card,.component-intro,.structured-note-item")
        || section?.querySelector(".section-head,h1,h2") || document.querySelector(".hero h1");
      reveal(el);
    });
    document.querySelector("[data-trr-return]")?.addEventListener("click", () => {
      if (document.activeElement?.matches("[data-trr-jump]")) reveal(document.activeElement);
    });
    // Hydration scripts may be registered after this listener in the bundle.
    queueMicrotask(localize);
    requestAnimationFrame(localize);
  }

  window.TrrReader = {theme, language, image, detail, offset,
    brand: () => document.querySelector(".trr-brand")?.cloneNode(true) || null};
  window.addEventListener("taffish-language-changed", localize);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
