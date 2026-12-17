const FILES = ["text-analyzer.js", "content.js"];
const classifyCache = new Map();
let offscreenPromise = null;

async function syncBadge(enabled) {
  if (typeof enabled !== "boolean") {
    const v = await chrome.storage.local.get("enabled");
    enabled = !!v.enabled;
  }
  await chrome.action.setBadgeBackgroundColor({ color: "#ff8a00" });
  await chrome.action.setBadgeText({ text: enabled ? "ON" : "" });
  await chrome.action.setTitle({
    title: enabled
      ? "AI Highlighter: ON — Click to turn off"
      : "AI Highlighter: OFF — Click to highlight AI posts in orange"
  });
}

async function ensureOffscreen() {
  if (!chrome.offscreen) throw new Error("Offscreen API unavailable");
  if (await chrome.offscreen.hasDocument()) return;
  if (!offscreenPromise) {
    offscreenPromise = chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["WORKERS"],
      justification: "Run local Transformers.js ONNX AI text detection model"
    }).finally(() => { offscreenPromise = null; });
  }
  await offscreenPromise;
}

function cacheKey(text) {
  const s = String(text || "").trim();
  return s.length + ":" + s.slice(0, 48) + ":" + s.slice(-48);
}

function setClassifyCache(key, val) {
  if (classifyCache.size >= 300) {
    const first = classifyCache.keys().next().value;
    if (first !== undefined) classifyCache.delete(first);
  }
  classifyCache.set(key, val);
}

async function warmup() {
  try {
    await ensureOffscreen();
    await chrome.runtime.sendMessage({ target: "offscreen", type: "warmup" });
  } catch (_) {}
}

chrome.runtime.onInstalled.addListener(() => syncBadge());
chrome.runtime.onStartup.addListener(() => syncBadge());

chrome.action.onClicked.addListener(async (tab) => {
  const { enabled } = await chrome.storage.local.get("enabled");
  const next = !enabled;
  await chrome.storage.local.set({ enabled: next });
  await syncBadge(next);

  if (next) {
    warmup();
    if (tab?.id && /^https?:/.test(tab.url || "")) {
      try {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: FILES });
      } catch (_) {}
    }
  }
});

chrome.storage.onChanged.addListener((ch) => {
  if (ch.enabled) syncBadge(!!ch.enabled.newValue);
});

chrome.runtime.onMessage.addListener((msg, _sender, send) => {
  if (msg?.target === "offscreen" || msg?.type === "modelStatus") return;

  if (msg?.type === "classifyText") {
    (async () => {
      try {
        const key = cacheKey(msg.text);
        if (classifyCache.has(key)) { send(classifyCache.get(key)); return; }
        await ensureOffscreen();
        const res = await chrome.runtime.sendMessage({ target: "offscreen", type: "classify", text: msg.text });
        if (res?.ok) setClassifyCache(key, res);
        send(res || { ok: false, error: "No response from neural worker" });
      } catch (e) {
        send({ ok: false, error: String(e?.message || e) });
      }
    })();
    return true;
  }
});
