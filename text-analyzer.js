// Heuristic + linguistic stylometry AI-text analyzer. Pure JS, no DOM or extension APIs.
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
    "thrilled to share", "heartfelt thank you", "incredible team",
    "here's the thing", "here’s the thing", "get comfortable being uncomfortable", "open more doors",
    "here's the catch", "here’s the catch", "here's what nobody tells you", "here’s what nobody tells you",
    "why that matters", "think of it as", "the takeaway"
  ];
  const WEAK = [
    "pivotal", "crucial", "holistic", "seamless", "seamlessly", "robust", "leverage", "leveraging",
    "foster", "fostering", "intricate", "vibrant", "bustling", "journey", "realm", "landscape",
    "moreover", "furthermore", "additionally", "in conclusion", "in summary", "overall",
    "ultimately", "navigate", "streamline", "empower", "transformative", "cutting-edge", "enhance",
    "mindset", "framework", "playbook", "blueprint", "ecosystem", "intentional", "resonates",
    "groundbreaking", "synergy", "unprecedented", "cornerstone", "unleash", "redefine",
    "next chapter", "welcoming", "collaborate", "memorable", "transparent"
  ];
  const ABSTRACT_NOUNS = [
    "impact", "growth", "effort", "clarity", "alignment", "execution", "perspective", "resilience",
    "authenticity", "excellence", "innovation", "transformation", "strategy", "potential", "synergy",
    "opportunity", "recognition", "milestone", "consistency", "disappointment", "purpose", "vision",
    "leadership", "value", "success", "culture", "productivity", "capability", "efficiency"
  ];

  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const build = (list) => new RegExp("(?<![\\p{L}])(?:" + list.map(esc).join("|") + ")(?![\\p{L}])", "giu");
  const STRONG_RE = build(STRONG);
  const WEAK_RE = build(WEAK);
  const ABSTRACT_RE = build(ABSTRACT_NOUNS);

  const STARTERS = /^(moreover|furthermore|additionally|in addition|overall|ultimately|in conclusion|in summary|consequently|importantly|notably|therefore|thus)\b/i;
  const PARTICIPLE_OPENER = /^(?:stepping|building|focusing|navigating|leveraging|embracing|ensuring|combining|working|moving|reflecting|creating|driving|making|turning|recognizing|understanding)\s+(?:a|an|the|on|in|into|onto|to|with|for|our|your|this|these|from|through)\b/i;
  const TRICOLON_RE = /\b[\p{L}-]{3,20},\s+[\p{L}-]{3,20},\s+and\s+[\p{L}-]{3,20}\b/giu;
  const CLAUSE_TRICOLON_RE = /\b[\p{L}-]+(?:\s+[\p{L}-]+){1,4},\s+[\p{L}-]+(?:\s+[\p{L}-]+){1,4},\s+and\s+[\p{L}-]+(?:\s+[\p{L}-]+){1,4}\b/giu;

  const PATTERNS = [
    /\bnot only\b[^.!?\n]{3,80}\bbut also\b/gi,
    /\bnot every\b[^.!?\n]{3,80}\bbut every\b/gi,
    /\bthat(?:'|’)?s where\b[^.!?\n]{2,50}\bcomes in\b/gi,
    /\b(?:it(?:'|’)?s|this\s+is|that(?:'|’)?s)\s+not\s+(?:just|only|merely|about\s+)?[^.!?\n]{2,60}[.,;—–-]+\s*(?:it(?:'|’)?s|this\s+is|that(?:'|’)?s)\s+(?:about\s+)?/gi,
    /\b(?:isn['’]t|wasn['’]t|aren['’]t|doesn['’]t|don['’]t)\s+(?:just|only|about\s+)?[^.!?\n]{2,60}[.,;—–-]+\s*(?:it(?:'|’)?s|they['’]?re|that['’]?s)\s+/gi,
    /\bwhether you(?:'|’)?re\b[^.!?\n]{2,80}\bor\b/gi,
    /\bstop\s+[\w'-]+ing\b[^.!?\n]{1,50}[.!?\n]\s*start\s+[\w'-]+ing\b/gi,
    /\bless\s+[\w'-]+\s*[.,—–-]+\s*more\s+[\w'-]+/gi,
    /\bthe\s+(?:best|top|great|most\s+successful)\s+[\w'-]+[^.!?\n]{2,55}[.!?\n]\s*they\s+/gi,
    /\bno\s+[\w'-]{2,20}[.!?\n]\s*no\s+[\w'-]{2,20}[.!?\n]\s*just\s+/gi
  ];
  const CONTRACTION = /\b(?:\w+n['’]t|\w+['’](?:re|ve|ll|d|m)|it['’]s|that['’]s|there['’]s|let['’]s)\b/gi;
  const CONCRETE_CUE = /\b(?:v?\d+\.\d+(?:\.\d+)?|\d{4}-\d{2}|\d+ms|\d+kb|\d+mb|https?:\/\/|localhost|\$\d+)\b|\([^)]{4,45}\)/gi;
  const CASUAL_CUE = /\b(?:tbh|imo|imho|fwiw|idk|ngl|lmao|lol|haha|ugh|btw|aka|kinda|sorta|gonna|wanna|gotta|ops|devs|repo|congrats|super annoying|turns out|anyway|is my advice)\b/gi;
  // Human quirks LLMs rarely emit: consecutive word repetition ("strong, strong"), slash-chained terms ("a/b/c"), subjectless fragments, "owns it's ..."
  const HUMAN_QUIRK = /\b([a-z]{3,})\s*,\s*\1\b|\b[a-z]{3,}\/[a-z]{3,}\/[a-z]{3,}\b|(?:^|[.!?]\s+)(?:also goes to show|makes a\b|no surety\b|turns out\b|looks like\b|pretty sure\b)|\b(?:owns|with|of|in|to|for|from)\s+it['’]s\s+(?!(?:a|an|the|not|been|just|very|really|only|all|more|clear|hard|easy|worth|important|time|never)\b)[a-z]{3,}/gi;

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
    const proseOnly = rawText.replace(/(?:^|\s)#[A-Za-z0-9_]+/g, " ");
    text = rawText.replace(/\s+/g, " ").trim();
    const words = proseOnly.match(/[\p{L}\p{N}'’-]+/gu) || [];
    const wc = words.length;
    const minWords = opts.minWords || 40;
    if (wc < minWords) return { score: null, words: wc, signals: [], note: "Too short to judge (need ~" + minWords + "+ words)." };

    const sentences = splitSentences(proseOnly);
    const lens = sentences.map((s) => s.split(/\s+/).length);
    const mean = lens.reduce((a, b) => a + b, 0) / (lens.length || 1);
    const sd = Math.sqrt(lens.reduce((a, b) => a + (b - mean) ** 2, 0) / (lens.length || 1));
    const cv = mean ? sd / mean : 0;

    // Floor word count at 60 for density denominators so a single stray word in a short post doesn't spike.
    const safeWc = Math.max(wc, 60);
    const per100 = (n) => (n / safeWc) * 100;

    // 1. Lexicon & abstract-vs-concrete balance
    const strongHits = proseOnly.match(STRONG_RE) || [];
    const weakHits = proseOnly.match(WEAK_RE) || [];
    const abstractHits = proseOnly.match(ABSTRACT_RE) || [];
    const phraseVal = clamp(per100(strongHits.length) / 1.2 + per100(weakHits.length) / 4);
    const abstractVal = clamp((per100(abstractHits.length) - 1.5) / 5);

    // 2. Syntactic & structural stylometry (independent of emojis/line breaks)
    const burstVal = lens.length >= 5 ? clamp((0.6 - cv) / 0.35) : 0;
    const starterHits = sentences.filter((s) => STARTERS.test(s) || PARTICIPLE_OPENER.test(s)).length;
    const starterFrac = starterHits / (sentences.length || 1);
    const transVal = sentences.length >= 4 ? clamp(starterFrac / 0.22) : clamp(starterHits * 0.3);

    const tricolonHits = count(TRICOLON_RE, proseOnly) + count(CLAUSE_TRICOLON_RE, proseOnly);
    const patHits = PATTERNS.reduce((n, re) => n + count(re, proseOnly), 0);
    const syntaxVal = clamp(per100(patHits) / 0.6 + per100(tricolonHits) / 1.4);

    // 3. Lexical smoothness (Root TTR in mid-band + low casual/concrete grounding)
    const lowerWords = words.map((w) => w.toLowerCase());
    const uniq = new Set(lowerWords).size;
    const rttr = uniq / Math.sqrt(wc);
    const smoothVocabVal = wc >= 55 ? clamp((rttr - 6.8) / 2.2) : 0;

    const emCount = count(/—/g, text);
    const emVal = emCount >= 2 ? clamp(per100(emCount) / 1.0) : emCount * 0.25;
    const conRate = (count(CONTRACTION, proseOnly) / wc) * 100;
    const conVal = wc >= 90 ? clamp((0.9 - conRate) / 0.9) : 0;

    // 4. Mild format & engagement-closer hint (kept small so formatting alone never flags a human post)
    const lines = rawText.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const bulletLead = lines.filter((l) => /^(?:✅|👉|🚀|💡|🔥|✨|➡️|→|📌|⚡|🎯|🔹|▪️|▸|•|1️⃣|2️⃣|3️⃣|\d+[.)\/]\s)/u.test(l)).length;
    const emojiTail = lines.filter((l) => /(?:✨|🚀|💡|🔥|✅|🎯|💪|🙌|👏|👇|💔)\s*$/u.test(l)).length;
    const fakeBold = count(/[\u{1D400}-\u{1D7FF}]{3,}/gu, rawText);
    const hooks = count(/(?:^|\n)\s*(?:here(?:'|’)?s (?:the thing|why|what|how|the truth)|here are \d+|\d+\s+(?:lessons|habits|ways|things|mistakes|shifts|tips|steps)\b|what separates|let that sink in|agree\?|do you agree\?|thoughts\?|what do you think\?|what['’]s (?:one|the biggest|your)\b|which (?:one|lesson)\b|would love to hear (?:it|your thoughts) in the comments|the truth is|stop scrolling|read that again|unpopular opinion|hot take|save this|repost this|follow\s+.{1,30}\s+for more|drop a\s)/gi, rawText);
    const tagCluster = /(?:^|\n)\s*(?:#[A-Za-z0-9_]+\s*){3,}$/.test(rawText) ? 0.3 : 0;
    const formatVal = clamp(bulletLead / 4 + emojiTail / 4 + hooks / 2 + fakeBold / 3 + tagCluster);

    // Human grounding offset: concrete details, named people/places/tools, casual speech, and human typos/fragments reduce false positives.
    const concreteHits = count(CONCRETE_CUE, rawText);
    const properNouns = count(/(?<=[a-z,]\s)[A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})*/g, proseOnly);
    const casualHits = count(CASUAL_CUE, rawText);
    const quirkHits = count(HUMAN_QUIRK, rawText);
    const highContractions = conRate >= 3.0 ? clamp((conRate - 2.5) / 4) : 0;
    const humanOffset = clamp(concreteHits * 0.06 + properNouns * 0.03 + casualHits * 0.09 + quirkHits * 0.14 + highContractions * 0.15) * 0.24;

    const parts = [
      ["Stock AI phrasing", phraseVal, 0.25, strongHits.length + weakHits.length + " hit(s): " + [...new Set([...strongHits, ...weakHits].map((s) => s.toLowerCase()))].slice(0, 6).join(", ")],
      ["Contrast & tricolon syntax", syntaxVal, 0.16, patHits + " contrast(s), " + tricolonHits + " 3-part list(s)"],
      ["Uniform sentence length", burstVal, 0.16, "variation " + cv.toFixed(2) + " (humans are usually > 0.5)"],
      ["Abstract noun density", abstractVal, 0.11, abstractHits.length + " abstract buzz-noun(s)"],
      ["Formal / participle openers", transVal, 0.10, Math.round(starterFrac * 100) + "% of sentences"],
      ["Smooth lexical band", smoothVocabVal, 0.06, "RTTR " + rttr.toFixed(2)],
      ["Em dashes", emVal, 0.06, per100(emCount).toFixed(1) + " per 100 words"],
      ["Low contractions", conVal, 0.04, conRate.toFixed(1) + " per 100 words"],
      ["Social-post template", formatVal, 0.06, bulletLead + " bullet(s), " + hooks + " hook(s)"]
    ];

    const raw = Math.max(0, parts.reduce((a, p) => a + p[1] * p[2], 0) - humanOffset);
    const score = Math.round(100 * clamp(raw * 1.7));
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
