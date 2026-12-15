// Injected into the page on demand or automatically. Scans text blocks and images, highlights AI content in orange.
(() => {
  if (window.__aiDetectorLoaded) {
    if (typeof window.__aiDetectorCleanup === "function") window.__aiDetectorCleanup();
    else return;
  }
  window.__aiDetectorLoaded = true;

  const CLASSES = ["aid-low", "aid-mid", "aid-high", "aid-info"];
  const style = document.createElement("style");
  style.textContent = `
    .aid-low  { outline: 2px solid #2e9e5b !important; outline-offset: 2px; }
    .aid-mid  { outline: 2px solid #e0a100 !important; outline-offset: 2px; }
    .aid-high { outline: 3px solid #d93636 !important; outline-offset: 2px; }
    .aid-info { outline: 3px dashed #7a4fd6 !important; outline-offset: 2px; }
    .aid-rel  { position: relative !important; }
    .aid-marker {
      background: rgba(255, 145, 0, 0.34) !important;
      border-radius: 0.15em;
      box-decoration-break: clone;
      -webkit-box-decoration-break: clone;
    }
    img.aid-ai { outline: 3px solid #ff8c00 !important; outline-offset: 2px; }
    .aid-ai[data-aid-label]::after {
      content: attr(data-aid-label);
      position: absolute;
      top: 4px;
      right: 4px;
      background: #ff7a00;
      color: #fff;
      font: 700 10px/1 system-ui, -apple-system, sans-serif;
      padding: 3px 7px;
      border-radius: 999px;
      letter-spacing: 0.2px;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
      z-index: 2147483640;
      pointer-events: none;
    }
    #aid-toast {
      position: fixed; z-index: 2147483647; right: 16px; bottom: 16px; max-width: 320px;
      background: #1b1b1f; color: #fff; font: 13px/1.4 system-ui, sans-serif; padding: 12px 14px;
      border-radius: 10px; box-shadow: 0 6px 24px rgba(0, 0, 0, .35);
    }
    #aid-toast b { font-size: 18px; }`;
  (document.head || document.documentElement).appendChild(style);

  let marked = [];
  const bucket = (s) => (s >= 55 ? "aid-high" : s >= 30 ? "aid-mid" : "aid-low");
  const label = (s) => (s >= 55 ? "Likely AI-written" : s >= 30 ? "Mixed signals" : "Likely human");

  function mark(el, cls, tip) {
    if (!("aidTitle" in el.dataset)) el.dataset.aidTitle = el.getAttribute("title") || "";
    el.classList.remove(...CLASSES);
    el.classList.add(cls);
    el.setAttribute("title", tip);
    if (!marked.includes(el)) marked.push(el);
  }
  function clearAll() {
    for (const el of marked) {
      el.classList.remove(...CLASSES);
      const t = el.dataset.aidTitle;
      if (t) el.setAttribute("title", t); else el.removeAttribute("title");
      delete el.dataset.aidTitle;
    }
    marked = [];
    document.getElementById("aid-toast")?.remove();
  }

  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 40 || r.height < 10) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none";
  };

  // ---------- Manual Text ----------
  function scanText() {
    clearAll();
    const nodes = [...document.querySelectorAll("p, li, blockquote, dd, td")].filter((el) => {
      if (el.closest("nav, footer, header, code, pre, textarea, [contenteditable=true], script, style")) return false;
      if (el.querySelector("p, li, blockquote")) return false;
      return visible(el) && (el.innerText || "").trim().split(/\s+/).length >= 40;
    });
    const results = [];
    let wSum = 0, sSum = 0;
    for (const el of nodes) {
      const text = el.innerText;
      const r = AID_analyzeText(text);
      if (r.score == null) continue;
      const tip = `AI Detector: ${r.score}/100 – ${label(r.score)}` + (r.signals[0] ? `\nTop signal: ${r.signals[0].name}` : "");
      mark(el, bucket(r.score), tip);
      wSum += r.words; sSum += r.score * r.words;
      results.push({ index: marked.indexOf(el), score: r.score, words: r.words, snippet: text.trim().slice(0, 120), signals: r.signals.slice(0, 3) });
    }
    results.sort((a, b) => b.score - a.score);
    return {
      kind: "text",
      blocks: results.length,
      overall: wSum ? Math.round(sSum / wSum) : null,
      flagged: results.filter((r) => r.score >= 55).length,
      top: results.slice(0, 8)
    };
  }

  function analyzeSelection(text) {
    const r = AID_analyzeText(text);
    document.getElementById("aid-toast")?.remove();
    const t = document.createElement("div");
    t.id = "aid-toast";
    t.innerHTML = r.score == null
      ? `<b>Too short</b><br>${r.note}`
      : `<b>${r.score}/100</b> – ${label(r.score)}<br>` +
        (r.signals.slice(0, 3).map((s) => `• ${s.name}: ${s.detail}`).join("<br>") || "No strong AI signals.") +
        (r.confidence === "low" ? "<br><i>Low confidence: short sample.</i>" : "");
    t.addEventListener("click", () => t.remove());
    document.documentElement.appendChild(t);
    setTimeout(() => t.remove(), 12000);
    return { kind: "selection", ...r };
  }

  // ---------- Images ----------
  const NAME_HINTS = /(midjourney|dall[-_ ]?e|stable[-_ ]?diffusion|sdxl|firefly|ai[-_ ]generated|ai[-_ ]art|generated[-_ ]by[-_ ]ai|leonardo\.ai|nightcafe|dreamstudio|imagen|gemini[-_ ]generated|chatgpt[-_ ]image|flux)/i;

  async function readHead(url, limit = 524288) {
    const res = await fetch(url, { credentials: "omit" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    while (total < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); total += value.length;
    }
    reader.cancel().catch(() => {});
    const buf = new Uint8Array(total);
    let o = 0; for (const c of chunks) { buf.set(c, o); o += c.length; }
    return buf;
  }

  function inspectBytes(buf) {
    let s = "";
    for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode.apply(null, buf.subarray(i, i + 8192));
    const found = [];
    const test = (re, name) => { if (re.test(s)) found.push(name); };
    test(/trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia|algorithmicMedia/, "IPTC: digital source type = AI-generated");
    test(/Midjourney/i, "Midjourney metadata");
    test(/DALL[·\-. ]?E|OpenAI/i, "OpenAI / DALL·E metadata");
    test(/Adobe Firefly|firefly/i, "Adobe Firefly metadata");
    test(/Stable Diffusion|Steps: \d+, Sampler:|sd-metadata|"sd_model_hash"|Negative prompt:/i, "Stable Diffusion generation parameters");
    test(/ComfyUI|"class_type"/, "ComfyUI workflow");
    test(/NovelAI/i, "NovelAI metadata");
    test(/Made with Google AI|Imagen|Gemini/i, "Google AI metadata");
    const hasC2PA = /c2pa|jumb/i.test(s) && /c2pa/i.test(s);
    return { found, hasC2PA };
  }

  async function inspectImage(url) {
    try {
      return inspectBytes(await readHead(url));
    } catch (_) {
      try {
        const r = await chrome.runtime.sendMessage({ type: "fetchHead", url });
        if (r && r.ok) return inspectBytes(new Uint8Array(r.bytes));
      } catch (_) {}
    }
    return null;
  }

  async function scanImages() {
    clearAll();
    const imgs = [...document.images].filter((i) => i.currentSrc && i.naturalWidth >= 128 && i.naturalHeight >= 128 && visible(i));
    const seen = new Set();
    const list = [];
    for (const img of imgs.slice(0, 60)) {
      const url = img.currentSrc;
      if (seen.has(url)) continue;
      seen.add(url);
      list.push(img);
    }
    const out = [];
    let unreadable = 0;
    const queue = [...list];
    const worker = async () => {
      while (queue.length) {
        const img = queue.shift();
        const url = img.currentSrc;
        const reasons = [];
        const nameText = [url.split("?")[0].split("/").pop(), img.alt, img.className].join(" ");
        if (NAME_HINTS.test(nameText)) reasons.push("Filename/alt text mentions an AI tool");
        const meta = url.startsWith("blob:") ? null : await inspectImage(url);
        if (!meta) unreadable++;
        else reasons.push(...meta.found);
        const verdict = reasons.length ? "ai" : meta && meta.hasC2PA ? "credentials" : meta ? "none" : "unknown";
        if (verdict === "ai") mark(img, "aid-high", "AI Detector: AI markers found\n• " + reasons.join("\n• "));
        else if (verdict === "credentials") mark(img, "aid-info", "AI Detector: has Content Credentials (C2PA) – provenance is verifiable, no AI marker found");
        out.push({ url, verdict, reasons, hasC2PA: !!(meta && meta.hasC2PA), w: img.naturalWidth, h: img.naturalHeight, index: marked.indexOf(img) });
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    out.sort((a, b) => ["ai", "credentials", "unknown", "none"].indexOf(a.verdict) - ["ai", "credentials", "unknown", "none"].indexOf(b.verdict));
    return {
      kind: "images",
      scanned: out.length,
      flagged: out.filter((o) => o.verdict === "ai").length,
      credentials: out.filter((o) => o.verdict === "credentials").length,
      unreadable,
      items: out.filter((o) => o.verdict !== "none").slice(0, 12)
    };
  }

  // ---------- Auto mode: zero-interaction orange marker highlighting while scrolling ----------
  const POST_SELECTORS = [
    // LinkedIn posts + comments (classic & newer DOM)
    ".feed-shared-update-v2__description",
    ".update-components-text",
    ".feed-shared-inline-show-more-text",
    ".feed-shared-text",
    ".attributed-text-segment-list__content",
    ".comments-comment-item__main-content",
    ".comments-comment-entity__content",
    ".comments-comment-item-content-body",
    '[data-testid="expandable-text-box"]',
    '[data-view-name="feed-commentary"]',
    // X / Twitter
    '[data-testid="tweetText"]',
    // Reddit
    'shreddit-post [slot="text-body"]',
    '[data-adclicklocation="text"]',
    // Facebook
    '[data-ad-preview="message"]',
    '[data-testid="post_message"]'
  ].join(",");

  const GENERIC = "p, blockquote, li";
  const EXCLUDE_ANCESTORS = "nav, footer, header, code, pre, textarea, [contenteditable=true], #aid-toast, #aid-status-pill, script, style, .update-components-actor, .feed-shared-actor, .feed-shared-social-action-bar, .social-details-social-counts";
  const LINKEDIN_POST_BODY = '.feed-shared-update-v2__description, .update-components-text, .feed-shared-inline-show-more-text, .feed-shared-text, [data-testid="expandable-text-box"], [data-view-name="feed-commentary"]';
  const LINKEDIN_CARD = '[data-view-name="feed-full-update"], [data-view-name="feed-update"], [data-urn^="urn:li:activity:"], [data-id^="urn:li:activity:"], .feed-shared-update-v2, .occludable-update, main [role="listitem"], [role="main"] [role="listitem"], [role="feed"] > div';

  const auto = { on: false, mo: null, timer: null, threshold: 50, cache: new WeakMap(), flagged: new Set(), lastCount: -1, lastScanned: 0 };

  function blockTarget(el) {
    let t = el;
    while (t.parentElement && getComputedStyle(t).display === "inline" && t.parentElement !== document.body && !t.parentElement.matches(LINKEDIN_CARD)) {
      t = t.parentElement;
    }
    return t;
  }

  function extractText(el) {
    return (el.innerText || "")
      .replace(/\s*[.…]*\s*see\s+more\s*$/i, "")
      .replace(/\s*…\s*more\s*$/i, "")
      .trim();
  }

  function highlightText(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue.trim() || !node.parentElement) return NodeFilter.FILTER_REJECT;
        if (node.parentElement.closest("script, style, noscript, textarea, input, select, button, [role=button], [contenteditable=true], svg, #aid-toast, #aid-status-pill, .aid-marker")) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const marker = document.createElement("span");
      marker.className = "aid-marker";
      node.parentNode.replaceChild(marker, node);
      marker.appendChild(node);
    }
  }

  function clearTextHighlights(root) {
    for (const marker of root.querySelectorAll(".aid-marker")) {
      const parent = marker.parentNode;
      while (marker.firstChild) parent.insertBefore(marker.firstChild, marker);
      marker.remove();
    }
  }

  function collectAutoCandidates() {
    const candidates = [];
    const seen = new Set();

    // Tier 1: Holistic social post / comment containers (never skip just because they contain <p> or <li>).
    for (const el of document.querySelectorAll(POST_SELECTORS)) {
      if (el.closest(EXCLUDE_ANCESTORS)) continue;
      if (el.querySelector(POST_SELECTORS)) continue; // prefer innermost post text container
      seen.add(el);
      candidates.push({ el, minWords: 15 });
    }

    // LinkedIn fallback for SDUI cards without known text container classes.
    if (location.hostname.endsWith("linkedin.com")) {
      for (const card of document.querySelectorAll(LINKEDIN_CARD)) {
        if (card.querySelector(LINKEDIN_POST_BODY)) continue;
        let foundInCard = false;
        for (const el of card.querySelectorAll('[dir="ltr"], span.break-words')) {
          if (seen.has(el) || el.closest(EXCLUDE_ANCESTORS) || el.closest("button, a")) continue;
          const text = extractText(el);
          const words = text ? text.split(/\s+/).length : 0;
          if (words < 15 || words > 800) continue;
          const ancestorDir = el.parentElement?.closest('[dir="ltr"], span.break-words');
          if (ancestorDir && card.contains(ancestorDir)) continue;
          seen.add(el);
          candidates.push({ el, minWords: 15 });
          foundInCard = true;
        }
        if (!foundInCard) {
          for (const p of card.querySelectorAll("p")) {
            if (p.closest(EXCLUDE_ANCESTORS) || p.closest("button, a")) continue;
            const text = extractText(p);
            const words = text ? text.split(/\s+/).length : 0;
            if (words < 15 || words > 800) continue;
            const box = p.parentElement;
            if (!box || box === card || seen.has(box)) continue;
            const boxText = extractText(box);
            const boxWords = boxText ? boxText.split(/\s+/).length : 0;
            if (boxWords < 15 || boxWords > 800) continue;
            seen.add(box);
            candidates.push({ el: box, minWords: 15 });
            foundInCard = true;
          }
        }
        // Final SDUI fallback: find the main text container inside a LinkedIn card even without known classes/dir="ltr"/<p>.
        if (!foundInCard) {
          let best = null;
          let bestLen = 0;
          for (const el of card.querySelectorAll("div, span")) {
            if (el === card || seen.has(el) || el.closest(EXCLUDE_ANCESTORS) || el.closest("button, a")) continue;
            if (el.querySelector("img, video, button[aria-label*='Like'], button[aria-label*='Comment'], .feed-shared-social-action-bar, .update-components-actor, .feed-shared-actor")) continue;
            const txt = extractText(el);
            const words = txt ? txt.split(/\s+/).length : 0;
            if (words >= 15 && words <= 800 && txt.length > bestLen) {
              best = el;
              bestLen = txt.length;
            }
          }
          if (best) {
            seen.add(best);
            candidates.push({ el: best, minWords: 15 });
          }
        }
      }
    }

    // Tier 2: Generic page paragraphs/blocks outside social post containers.
    const hasSeenAncestor = (el) => {
      for (let p = el; p; p = p.parentElement) if (seen.has(p)) return true;
      return false;
    };
    for (const el of document.querySelectorAll(GENERIC)) {
      if (hasSeenAncestor(el) || el.closest(EXCLUDE_ANCESTORS) || el.closest(POST_SELECTORS)) continue;
      if (el.querySelector(GENERIC)) continue;
      candidates.push({ el, minWords: 35 });
    }

    if (!location.hostname.endsWith("linkedin.com")) return candidates;

    const byCard = new Map();
    const ungrouped = [];
    for (const candidate of candidates) {
      const card = candidate.el.closest(LINKEDIN_CARD);
      if (!card) {
        ungrouped.push(candidate);
        continue;
      }
      const current = byCard.get(card);
      if (!current || extractText(candidate.el).length > extractText(current.el).length) {
        byCard.set(card, candidate);
      }
    }

    return [...ungrouped, ...byCard.values()];
  }

  function autoSweep() {
    auto.timer = null;
    if (!auto.on) return;

    const candidates = collectAutoCandidates();
    auto.lastScanned = candidates.length;
    let budget = 40;
    const toFlag = [];
    const toUnflag = [];

    for (const { el, minWords } of candidates) {
      const r = el.getBoundingClientRect();
      if (r.height < 10 || r.width < 40) continue;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none") continue;

      const text = extractText(el);
      const sig = text.length + ":" + text.slice(0, 24) + ":" + text.slice(-24);
      let c = auto.cache.get(el);
      if (!c || c.sig !== sig || c.th !== auto.threshold) {
        if (budget-- <= 0) { schedule(120); break; }
        const res = AID_analyzeText(text, { minWords });
        c = { sig, th: auto.threshold, score: res.score, top: res.signals[0] && res.signals[0].name, target: c ? c.target : null };
        auto.cache.set(el, c);
      }

      if (c.score == null) {
        if (c.target && c.target.classList.contains("aid-ai")) toUnflag.push(c.target);
        continue;
      }
      if (c.score >= auto.threshold) {
        const t = c.target || (c.target = blockTarget(el));
        toFlag.push({ t, score: c.score, top: c.top });
      } else if (c.target && c.target.classList.contains("aid-ai")) {
        toUnflag.push(c.target);
      }
    }

    // Apply DOM mutations in a single write batch after all geometry/text reads.
    for (const { t, score, top } of toFlag) {
      if (!("aidTitle" in t.dataset)) t.dataset.aidTitle = t.getAttribute("title") || "";
      if (getComputedStyle(t).position === "static") t.classList.add("aid-rel");
      t.classList.add("aid-ai");
      t.dataset.aidLabel = "AI " + score + "%";
      t.setAttribute("title", "AI Detector: " + score + "/100" + (top ? " – " + top : ""));
      highlightText(t);
      auto.flagged.add(t);
    }
    for (const t of toUnflag) {
      clearTextHighlights(t);
      t.classList.remove("aid-ai", "aid-rel");
      t.removeAttribute("data-aid-label");
      if ("aidTitle" in t.dataset) {
        if (t.dataset.aidTitle) t.setAttribute("title", t.dataset.aidTitle);
        else t.removeAttribute("title");
        delete t.dataset.aidTitle;
      }
      auto.flagged.delete(t);
    }

    for (const t of auto.flagged) {
      if (!t.isConnected) {
        clearTextHighlights(t);
        auto.flagged.delete(t);
      }
    }
    reportCount();
  }

  function reportCount() {
    const n = auto.flagged.size;
    if (n === auto.lastCount) return;
    auto.lastCount = n;
    try { chrome.runtime.sendMessage({ type: "count", n }); } catch (_) {}
  }

  function schedule(ms = 260) {
    if (!auto.on || auto.timer) return;
    auto.timer = setTimeout(autoSweep, ms);
  }

  const onScroll = () => schedule(200);
  const onNav = () => schedule(350);

  function showStatusPill(text, bg) {
    document.getElementById("aid-status-pill")?.remove();
    const pill = document.createElement("div");
    pill.id = "aid-status-pill";
    pill.textContent = text;
    pill.style.cssText = `position:fixed;right:16px;bottom:16px;z-index:2147483647;background:${bg};color:#fff;font:600 12px/1.3 system-ui,-apple-system,sans-serif;padding:8px 12px;border-radius:999px;box-shadow:0 4px 16px rgba(0,0,0,.28);pointer-events:none;`;
    (document.body || document.documentElement).appendChild(pill);
    setTimeout(() => pill.remove(), 2600);
  }

  function startAuto(notify = false) {
    if (auto.on) {
      autoSweep();
      if (notify) showStatusPill("AI Detector: ON — " + auto.flagged.size + " AI highlighted (scanned " + auto.lastScanned + ")", "#ff7a00");
      return;
    }
    auto.on = true;
    const root = document.body || document.documentElement;
    auto.mo = new MutationObserver(() => schedule(350));
    auto.mo.observe(root, { childList: true, subtree: true, characterData: true });
    addEventListener("scroll", onScroll, { passive: true, capture: true });
    addEventListener("popstate", onNav, { passive: true });
    addEventListener("hashchange", onNav, { passive: true });
    autoSweep();
    if (notify) showStatusPill("AI Detector: ON — " + auto.flagged.size + " AI highlighted (scanned " + auto.lastScanned + ")", "#ff7a00");
  }

  function stopAuto(notify = false) {
    if (!auto.on) return;
    auto.on = false;
    auto.mo && auto.mo.disconnect();
    auto.mo = null;
    removeEventListener("scroll", onScroll, { capture: true });
    removeEventListener("popstate", onNav);
    removeEventListener("hashchange", onNav);
    clearTimeout(auto.timer); auto.timer = null;
    document.querySelectorAll(".aid-ai").forEach((el) => {
      clearTextHighlights(el);
      el.classList.remove("aid-ai", "aid-rel");
      el.removeAttribute("data-aid-label");
      if ("aidTitle" in el.dataset) {
        if (el.dataset.aidTitle) el.setAttribute("title", el.dataset.aidTitle);
        else el.removeAttribute("title");
        delete el.dataset.aidTitle;
      }
    });
    auto.flagged.clear();
    auto.cache = new WeakMap();
    auto.lastCount = -1;
    reportCount();
    if (notify) showStatusPill("AI Detector: OFF", "#333");
  }

  function applySettings(autoSites, threshold) {
    if (threshold) auto.threshold = threshold;
    if (autoSites && autoSites[location.origin]) {
      if (auto.on) schedule(50); else startAuto();
    } else {
      stopAuto();
    }
  }

  chrome.storage.local.get(["autoSites", "threshold"], (v) => applySettings(v.autoSites, v.threshold));
  chrome.storage.onChanged.addListener((ch) => {
    if (ch.autoSites || ch.threshold) {
      chrome.storage.local.get(["autoSites", "threshold"], (v) => applySettings(v.autoSites, v.threshold));
    }
  });

  chrome.runtime.onMessage.addListener((msg, _s, send) => {
    (async () => {
      try {
        if (msg.type === "startAuto") { startAuto(true); send({ ok: true, n: auto.flagged.size }); }
        else if (msg.type === "stopAuto") { stopAuto(true); send({ ok: true }); }
        else if (msg.type === "getCount") send({ ok: true, n: auto.flagged.size, on: auto.on });
        else if (msg.type === "scanText") send(scanText());
        else if (msg.type === "scanImages") send(await scanImages());
        else if (msg.type === "analyzeSelection") send(analyzeSelection(msg.text));
        else if (msg.type === "focus") { marked[msg.index]?.scrollIntoView({ behavior: "smooth", block: "center" }); send({ ok: true }); }
        else if (msg.type === "clear") { clearAll(); send({ ok: true }); }
        else if (msg.type === "ping") send({ ok: true });
      } catch (e) { send({ error: String(e && e.message || e) }); }
      window.__aiDetectorCleanup = () => {
    stopAuto(false);
    clearAll();
    style.remove();
    window.__aiDetectorLoaded = false;
  };
})();
    return true;
  });
  window.__aiDetectorCleanup = () => {
    stopAuto(false);
    clearAll();
    style.remove();
    window.__aiDetectorLoaded = false;
  };
})();
