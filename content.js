// When switched on: as the page loads and as you scroll, highlight AI-written paragraphs in orange.
// Uses two-stage local detection: instant linguistic stylometry + local neural RoBERTa ONNX classifier.
// No scores, badges, or panels; highlights use the CSS Custom Highlight API so page markup stays untouched.
(() => {
  if (window.__aidLoaded) return;
  window.__aidLoaded = true;

  const THRESHOLD = 50;   // calibrated score (0-100) at or above which a paragraph highlights as AI
  const MIN_WORDS = 20;   // shorter blocks are too small to judge
  const MIN_NEURAL_WORDS = 45; // neural detector runs on 45+ word posts or whenever stylometry sees signals >= 25
  const NEAR = 1500;      // only look at blocks within this many px of the viewport
  const POST_ROOT = [
    ".update-components-text",
    ".feed-shared-inline-show-more-text",
    ".feed-shared-update-v2__description",
    ".feed-shared-text",
    "[data-testid='expandable-text-box']",
    "[data-view-name='feed-commentary']",
    ".comments-comment-item__main-content",
    ".comments-comment-entity__content"
  ].join(",");
  const SKIP_PATH = /^\/(jobs|messaging|learning|premium|help|settings|mynetwork|notifications)(\/|$)/;
  const SKIP = [
    "nav,button,textarea,input,select,script,style,noscript,svg,code,pre",
    "[contenteditable='true'],[role='button'],[role='navigation'],.visually-hidden",
    ".update-components-actor,.update-components-actor__meta,.update-components-actor__description",
    ".feed-shared-actor,.feed-shared-actor__meta,.feed-shared-actor__description",
    ".update-components-header,.feed-shared-header,.social-details-social-counts,.feed-shared-social-action-bar",
    ".update-components-article,.feed-shared-article,.update-components-entity",
    "[data-view-name*='actor'],[data-view-name*='header'],[data-view-name*='social-counts']"
  ].join(",");
  const NAME = "aid-ai";

  const style = document.createElement("style");
  style.textContent =
    "::highlight(" + NAME + "){background-color:rgba(255,140,0,.45);}" +
    ".aid-fallback{background-color:rgba(255,140,0,.28)!important;}";
  document.documentElement.appendChild(style);

  const cache = new WeakMap();     // block element -> { key, sig, stylo, neural, ai }
  const neuralCache = new Map();   // text signature -> aiProb (0-100)
  const pending = new Set();       // signatures currently queued or in-flight
  let neuralQueue = [];
  let draining = false;
  let on = false, mo = null, timer = null, fallbackEls = new Set();

  const isInline = (el, memo) => {
    let v = memo.get(el);
    if (v === undefined) { const d = getComputedStyle(el).display; v = d.startsWith("inline") || d === "contents"; memo.set(el, v); }
    return v;
  };

  // Group the page's visible text by the block-level element that actually contains it.
  function textBlocks() {
    const blocks = new Map(), inlineMemo = new Map(), skipMemo = new Map();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (!/\S/.test(n.nodeValue)) return NodeFilter.FILTER_REJECT;
        const p = n.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        let skip = skipMemo.get(p);
        if (skip === undefined) { skip = !!p.closest(SKIP); skipMemo.set(p, skip); }
        return skip ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      }
    });
    while (walker.nextNode()) {
      const n = walker.currentNode;
      let b = n.parentElement.closest(POST_ROOT);
      if (!b) {
        b = n.parentElement;
        while (b && b !== document.body && isInline(b, inlineMemo)) b = b.parentElement;
      }
      if (!b) continue;
      let rec = blocks.get(b);
      if (!rec) { rec = { el: b, words: 0, chars: 0, nodes: [] }; blocks.set(b, rec); }
      rec.words += (n.nodeValue.match(/\S+/g) || []).length;
      rec.chars += n.nodeValue.length;
      rec.nodes.push(n);
    }
    return blocks.values();
  }

  function combinedVerdict(stylo, neural, words) {
    if (stylo == null) return false;
    if (neural == null) return stylo >= THRESHOLD;
    // Guard short zero-stylometry posts and require high neural confidence (>= 90%) when stylometry is < 8.
    if (stylo < 8 && (words < 60 || neural < 90)) return false;
    return Math.round(0.65 * neural + 0.35 * stylo) >= THRESHOLD;
  }

  async function drainNeuralQueue() {
    if (draining) return;
    draining = true;
    try {
      while (on && neuralQueue.length) {
        const job = neuralQueue.shift();
        const { el, key, sig, text } = job;
        if (!el.isConnected) { pending.delete(sig); continue; }
        if (neuralCache.has(sig)) {
          pending.delete(sig);
          const cur = cache.get(el);
          if (cur && cur.key === key) {
            cur.neural = neuralCache.get(sig);
            const nextAi = combinedVerdict(cur.stylo, cur.neural, cur.words);
            if (nextAi !== cur.ai) { cur.ai = nextAi; schedule(30); }
          }
          continue;
        }
        try {
          const res = await chrome.runtime.sendMessage({ type: "classifyText", text });
          pending.delete(sig);
          if (!on) break;
          if (res?.ok && typeof res.aiProb === "number") {
            if (neuralCache.size >= 300) {
              const first = neuralCache.keys().next().value;
              if (first !== undefined) neuralCache.delete(first);
            }
            neuralCache.set(sig, res.aiProb);
            const cur = cache.get(el);
            if (cur && cur.key === key) {
              cur.neural = res.aiProb;
              const nextAi = combinedVerdict(cur.stylo, cur.neural, cur.words);
              if (nextAi !== cur.ai) { cur.ai = nextAi; schedule(30); }
            }
          }
        } catch (_) {
          pending.delete(sig);
        }
      }
    } finally {
      draining = false;
    }
  }

  function isNonProseBlock(rec, text) {
    if (rec.el.closest("a") || rec.nodes.every((n) => n.parentElement && n.parentElement.closest("a"))) return true;
    const rect = rec.el.getBoundingClientRect();
    if (rect.height <= 28) return true; // 20+ words in <= 28px means a 1-line clipped/truncated headline or label
    const checkClip = (el) => {
      if (!el) return false;
      const cs = getComputedStyle(el);
      const clamp = cs.webkitLineClamp || cs.getPropertyValue("-webkit-line-clamp");
      return cs.whiteSpace === "nowrap" || cs.textOverflow === "ellipsis" || clamp === "1";
    };
    if (checkClip(rec.el) || rec.nodes.some((n) => checkClip(n.parentElement))) return true;
    // Pipe/bullet-separated profile bios with no real multi-word sentences
    if ((text.match(/[|•·]/g) || []).length >= 2 && text.split(/[.!?]+/).filter((s) => s.trim().split(/\s+/).length >= 6).length === 0) return true;
    return false;
  }

  function isAI(rec) {
    const key = rec.words + ":" + rec.chars;
    const c = cache.get(rec.el);
    if (c && c.key === key) {
      if (c.neural == null && c.sig && neuralCache.has(c.sig)) {
        c.neural = neuralCache.get(c.sig);
        c.ai = combinedVerdict(c.stylo, c.neural, c.words);
      }
      return c.ai;
    }

    const text = (rec.el.innerText || "").replace(/\s*(?:…|\.\.\.)?\s*(?:see|show)\s+more\s*$/i, "").trim();
    if (isNonProseBlock(rec, text)) {
      cache.set(rec.el, { key, sig: null, words: rec.words, stylo: null, neural: null, ai: false });
      return false;
    }
    const r = AID_analyzeText(text, { minWords: MIN_WORDS });
    const stylo = r.score;
    // Skip non-prose checklist/resource cards (6+ short lines, < 2 prose sentences) ONLY when stylometry sees no AI signals.
    if (stylo != null && stylo < 10) {
      const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
      const proseSentences = text.split(/(?<=[.!?])\s+/).filter((s) => s.trim().split(/\s+/).length >= 7).length;
      if (lines.length >= 6 && proseSentences < 2) {
        cache.set(rec.el, { key, sig: null, words: rec.words, stylo, neural: null, ai: false });
        return false;
      }
    }
    const sig = text.length + ":" + text.slice(0, 32) + ":" + text.slice(-32);
    const neural = neuralCache.has(sig) ? neuralCache.get(sig) : null;
    const ai = combinedVerdict(stylo, neural, rec.words);

    cache.set(rec.el, { key, sig, words: rec.words, stylo, neural, ai });

    if (stylo != null && (rec.words >= MIN_NEURAL_WORDS || stylo >= 25) && neural == null && !pending.has(sig)) {
      pending.add(sig);
      neuralQueue.push({ el: rec.el, key, sig, text });
    }
    return ai;
  }

  // Highlight the text nodes themselves, never the block, so images, buttons and spacing are left alone.
  function paint(recs) {
    if (window.CSS && CSS.highlights && typeof Highlight === "function") {
      const ranges = [];
      for (const rec of recs) for (const n of rec.nodes) {
        if (!n.isConnected) continue;
        const r = document.createRange();
        r.selectNodeContents(n);
        ranges.push(r);
      }
      if (!ranges.length) CSS.highlights.delete(NAME);
      else CSS.highlights.set(NAME, new Highlight(...ranges));
    } else { // very old Chrome: tint the block instead
      const els = recs.map((rec) => rec.el);
      for (const el of fallbackEls) if (!els.includes(el)) el.classList.remove("aid-fallback");
      for (const el of els) el.classList.add("aid-fallback");
      fallbackEls = new Set(els);
    }
  }

  function sweep() {
    timer = null;
    if (!on) return;
    if (SKIP_PATH.test(location.pathname)) { paint([]); return; }
    const flagged = [];
    let budget = 40;
    for (const rec of textBlocks()) {
      if (rec.words < MIN_WORDS) continue;
      const r = rec.el.getBoundingClientRect();
      if (r.height < 10 || r.bottom < -NEAR || r.top > innerHeight + NEAR) continue;
      const c = cache.get(rec.el);
      if ((!c || c.key !== rec.words + ":" + rec.chars) && budget-- <= 0) { schedule(150); continue; }
      if (isAI(rec)) flagged.push(rec);
    }
    paint(flagged);
    if (neuralQueue.length) drainNeuralQueue();
  }

  function schedule(ms) {
    if (!on || timer) return;
    timer = setTimeout(sweep, ms);
  }
  const onScroll = () => schedule(200);

  function start() {
    if (on) return;
    on = true;
    mo = new MutationObserver(() => schedule(400));
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    addEventListener("scroll", onScroll, { passive: true, capture: true });
    sweep();
  }

  function stop() {
    if (!on) return;
    on = false;
    mo && mo.disconnect(); mo = null;
    removeEventListener("scroll", onScroll, { capture: true });
    clearTimeout(timer); timer = null;
    neuralQueue = [];
    pending.clear();
    paint([]);
  }

  try {
    chrome.storage.local.get("enabled", (v) => (v.enabled ? start() : stop()));
    chrome.storage.onChanged.addListener((ch) => { if (ch.enabled) ch.enabled.newValue ? start() : stop(); });
  } catch (_) { /* extension was reloaded; this page needs a refresh */ }
})();
