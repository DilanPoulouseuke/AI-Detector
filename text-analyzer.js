// Heuristic AI-text analyzer. Pure function, no DOM or extension APIs, so it can be unit tested in Node.
(function (root) {
  const STRONG = [
    "delve", "delves", "delving", "tapestry", "testament to", "a testament", "in today's fast-paced",
    "in today’s fast-paced", "it's important to note", "it’s important to note", "it is important to note",
    "it's worth noting", "it’s worth noting", "it is worth noting", "navigate the complexities",
    "rich tapestry", "game-changer", "unlock the potential", "embark on", "ever-evolving",
    "as an ai language model", "i hope this helps", "let's dive", "let’s dive", "dive into",
    "harness the power", "elevate your", "multifaceted", "plays a crucial role", "play a crucial role",
    "in the realm of", "stands as a", "underscores the", "underscoring the", "comprehensive guide",
    "at the end of the day", "a myriad of", "plethora of", "shed light on", "pave the way",
    "let's break this down", "let’s break this down", "let's break it down", "let’s break it down",
    "serves as a reminder", "uncomfortable truth", "most people get this wrong", "nobody talks about",
    "supercharge your", "paradigm shift", "double down on", "move the needle", "needle-mover",
    "the future belongs to", "actionable insights", "key takeaways", "let that sink in", "read that again",
    "a small reminder that", "friendly reminder that", "gentle reminder that", "no matter what",
    "deeply grateful", "meaningful impact", "coming full circle", "solve complex problems",
    "thrilled to share", "heartfelt thank you", "incredible team"
  ];
  const WEAK = [
    "pivotal", "crucial", "holistic", "seamless", "seamlessly", "robust", "leverage", "leveraging",
    "foster", "fostering", "intricate", "vibrant", "bustling", "journey", "realm", "landscape",
    "moreover", "furthermore", "additionally", "in conclusion", "in summary", "overall",
    "ultimately", "navigate", "streamline", "empower", "transformative", "cutting-edge", "enhance",
    "mindset", "framework", "playbook", "blueprint", "ecosystem", "intentional", "resonates",
    "groundbreaking", "synergy", "unprecedented", "cornerstone", "unleash", "redefine",
    "excited to share", "key features", "components used", "working principle",
    "next chapter", "welcoming", "collaborate", "memorable", "transparent"
  ];
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const build = (list) => new RegExp("(?<![\\p{L}])(?:" + list.map(esc).join("|") + ")(?![\\p{L}])", "giu");
  const STRONG_RE = build(STRONG);
  const WEAK_RE = build(WEAK);
  const STARTERS = /^(moreover|furthermore|additionally|in addition|overall|ultimately|in conclusion|in summary|consequently|importantly|notably|therefore|thus)\b/i;
  const PATTERNS = [
    /\bnot only\b[^.!?\n]{3,80}\bbut also\b/gi,
    /\bnot every\b[^.!?\n]{3,80}\bbut every\b/gi,
    /\b(?:it(?:'|’)?s|this\s+is|that(?:'|’)?s)\s+not\s+(?:just|only|merely|about\s+)?[^.!?\n]{2,60}[.,;—–-]+\s*(?:it(?:'|’)?s|this\s+is|that(?:'|’)?s)\s+(?:about\s+)?/gi,
    /\b(?:isn['’]t|wasn['’]t|aren['’]t|doesn['’]t|don['’]t)\s+(?:just|only|about\s+)?[^.!?\n]{2,60}[.,;—–-]+\s*(?:it(?:'|’)?s|they['’]?re|that['’]?s)\s+/gi,
    /\bwhether you(?:'|’)?re\b[^.!?\n]{2,80}\bor\b/gi,
    /\bstop\s+[\w'-]+ing\b[^.!?\n]{1,50}[.!?\n]\s*start\s+[\w'-]+ing\b/gi,
    /\bless\s+[\w'-]+\s*[.,—–-]+\s*more\s+[\w'-]+/gi
  ];
  const CONTRACTION = /\b(?:\w+n['’]t|\w+['’](?:re|ve|ll|d|m)|it['’]s|that['’]s|there['’]s|let['’]s)\b/gi;

  const clamp = (x) => Math.max(0, Math.min(1, x));
  const count = (re, s) => (s.match(re) || []).length;

  function splitSentences(rawText) {
    const out = [];
    for (const block of rawText.split(/\n+/)) {
      const clean = block.replace(/\s+/g, " ").trim();
      if (!clean) continue;
      for (const s of clean.split(/(?<=[.!?])\s+(?=[A-Z"“'(])/)) {
        if (s.trim().split(/\s+/).length >= 3) out.push(s.trim());
      }
    }
    return out;
  }

  function analyze(text, opts) {
    opts = opts || {};
    const rawText = text || "";
    text = rawText.replace(/\s+/g, " ").trim();
    const words = text.match(/[\p{L}\p{N}'’-]+/gu) || [];
    const wc = words.length;
    const minWords = opts.minWords || 40;
    if (wc < minWords) return { score: null, words: wc, signals: [], note: "Too short to judge (need ~" + minWords + "+ words)." };

    const sentences = splitSentences(rawText);
    const lens = sentences.map((s) => s.split(/\s+/).length);
    const mean = lens.reduce((a, b) => a + b, 0) / (lens.length || 1);
    const sd = Math.sqrt(lens.reduce((a, b) => a + (b - mean) ** 2, 0) / (lens.length || 1));
    const cv = mean ? sd / mean : 0;

    // Floor word count at 60 for density denominators so a single stray word in a short post doesn't spike.
    const safeWc = Math.max(wc, 60);
    const per100 = (n) => (n / safeWc) * 100;
    const strongHits = text.match(STRONG_RE) || [];
    const weakHits = text.match(WEAK_RE) || [];
    const phraseVal = clamp(per100(strongHits.length) / 1.2 + per100(weakHits.length) / 4);
    const burstVal = lens.length >= 5 ? clamp((0.6 - cv) / 0.35) : 0;
    const starterFrac = sentences.filter((s) => STARTERS.test(s)).length / (sentences.length || 1);
    const transVal = clamp(starterFrac / 0.2);
    const patHits = PATTERNS.reduce((n, re) => n + count(re, rawText), 0);
    const patVal = clamp(per100(patHits) / 0.6);
    const emVal = clamp(per100(count(/—/g, text)) / 0.8);
    const conRate = (count(CONTRACTION, text) / wc) * 100;
    const conVal = wc >= 100 ? clamp((0.8 - conRate) / 0.8) : 0;

    // Social-feed style: bullet/emoji lines, listicles, engagement-bait hooks (LinkedIn / X posts)
    const lines = rawText.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const bulletLead = lines.filter((l) => /^(?:✅|👉|🚀|💡|🔥|✨|➡️|→|📌|⚡|🎯|🔹|▪️|▸|•|1️⃣|2️⃣|3️⃣|\d+[.)\/]\s)/u.test(l)).length;
    const emojiTail = lines.filter((l) => /(?:✨|🚀|💡|🔥|✅|🎯|💪|🙌|👏|👇|💔)\s*$/u.test(l)).length;
    const hooks = count(/(?:^|\n)\s*(?:here(?:'|’)?s (?:the thing|why|what|how|the truth)|here are \d+|\d+\s+(?:lessons|habits|ways|things|mistakes|shifts|tips|steps)\b|what separates|let that sink in|agree\?|do you agree\?|thoughts\?|what do you think\?|what['’]s (?:one|the biggest|your)\b|which (?:one|lesson)\b|the truth is|stop scrolling|read that again|unpopular opinion|hot take|save this|drop a\s)/gi, rawText);
    const avgLineWords = wc / (lines.length || 1);
    const broetryCadence = lines.length >= 5 && avgLineWords >= 4 && avgLineWords <= 15 ? 0.3 : 0;
    const tagCluster = /(?:^|\n)\s*(?:#[A-Za-z0-9_]+\s*){3,}$/.test(rawText) ? 0.35 : 0;
    const socialVal = clamp(bulletLead / 3 + emojiTail / 3 + hooks / 2 + broetryCadence + tagCluster);

    const parts = [
      ["Stock AI phrases", phraseVal, 0.3, strongHits.length + weakHits.length + " hit(s): " + [...new Set([...strongHits, ...weakHits].map((s) => s.toLowerCase()))].slice(0, 6).join(", ")],
      ["Uniform sentence length", burstVal, 0.2, "variation " + cv.toFixed(2) + " (humans are usually > 0.5)"],
      ["Formal transitions", transVal, 0.12, Math.round(starterFrac * 100) + "% of sentences open with one"],
      ["Contrast patterns", patVal, 0.1, patHits + " “not only… but also” / contrast construction(s)"],
      ["Em dashes", emVal, 0.08, per100(count(/—/g, text)).toFixed(1) + " per 100 words"],
      ["No contractions", conVal, 0.08, conRate.toFixed(1) + " per 100 words"],
      ["Social-post template", socialVal, 0.12, bulletLead + " list/emoji line(s), " + hooks + " hook line(s)"]
    ];
    const raw = parts.reduce((a, p) => a + p[1] * p[2], 0);
    const score = Math.round(100 * clamp(raw * 1.6));
    return {
      score,
      words: wc,
      confidence: wc >= 150 && lens.length >= 6 ? "ok" : "low",
      signals: parts.filter((p) => p[1] > 0.15).sort((a, b) => b[1] * b[2] - a[1] * a[2]).map((p) => ({ name: p[0], strength: Math.round(p[1] * 100), detail: p[3] }))
    };
  }

  root.AID_analyzeText = analyze;
  if (typeof module !== "undefined" && module.exports) module.exports = { analyze };
})(typeof globalThis !== "undefined" ? globalThis : this);
