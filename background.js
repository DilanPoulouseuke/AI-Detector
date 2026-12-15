const FILES = ["text-analyzer.js", "scanner.js"];
const scriptId = (origin) => "aid-" + origin.replace(/[^a-z0-9]/gi, "");
const tabCounts = new Map();

function getOrigin(url) {
  try {
    const u = new URL(url || "");
    if (!/^https?:$/.test(u.protocol)) return null;
    if (u.hostname === "chromewebstore.google.com") return null;
    return u.origin;
  } catch (_) {
    return null;
  }
}

async function enableSite(origin) {
  const id = scriptId(origin);
  const def = { id, matches: [origin + "/*"], js: FILES, runAt: "document_idle", persistAcrossSessions: true };
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
  if (existing.length) await chrome.scripting.updateContentScripts([def]);
  else await chrome.scripting.registerContentScripts([def]);
}

async function disableSite(origin) {
  try {
    await chrome.scripting.unregisterContentScripts({ ids: [scriptId(origin)] });
  } catch (_) {}
}

async function syncBadge(tabId, url) {
  if (tabId == null) return;
  const origin = getOrigin(url);
  if (!origin) {
    chrome.action.setBadgeText({ tabId, text: "" });
    chrome.action.setTitle({ tabId, title: "AI Detector (unavailable on this page)" });
    return;
  }
  const { autoSites } = await chrome.storage.local.get("autoSites");
  const active = !!(autoSites && autoSites[origin]);
  if (!active) {
    tabCounts.delete(tabId);
    chrome.action.setBadgeText({ tabId, text: "" });
    chrome.action.setTitle({ tabId, title: "AI Detector: OFF — Click to highlight AI posts in orange" });
    return;
  }
  const n = tabCounts.get(tabId) || 0;
  chrome.action.setBadgeBackgroundColor({ color: "#ff8a00", tabId });
  chrome.action.setBadgeText({ tabId, text: n > 0 ? String(n) : "ON" });
  chrome.action.setTitle({ tabId, title: "AI Detector: ON (" + n + " flagged) — Click to turn off" });
}

let menuPromise = Promise.resolve();
function createMenus() {
  menuPromise = menuPromise.then(() => new Promise((resolve) => {
    chrome.contextMenus.removeAll(async () => {
      void chrome.runtime.lastError;
      const ignore = () => { void chrome.runtime.lastError; };
      chrome.contextMenus.create({
        id: "aid-check-selection",
        title: "Check selected text for AI",
        contexts: ["selection"]
      }, ignore);
      chrome.contextMenus.create({
        id: "aid-scan-images",
        title: "Scan images for AI metadata",
        contexts: ["action", "page"]
      }, ignore);
      chrome.contextMenus.create({
        id: "aid-sens",
        title: "AI Sensitivity",
        contexts: ["action"]
      }, ignore);
      const { threshold = 50 } = await chrome.storage.local.get("threshold");
      for (const [val, label] of [[65, "Strict (fewer flags)"], [50, "Balanced (default)"], [38, "Sensitive (more flags)"]]) {
        chrome.contextMenus.create({
          id: "aid-sens-" + val,
          parentId: "aid-sens",
          type: "radio",
          title: label,
          checked: threshold === val,
          contexts: ["action"]
        }, ignore);
      }
      resolve();
    });
  }));
  return menuPromise;
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.action.setBadgeBackgroundColor({ color: "#ff8a00" });
  createMenus();
});

chrome.runtime.onStartup.addListener(() => {
  createMenus();
});

// Zero-interaction 1-click toggle when clicking the toolbar icon.
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id) return;
  if (!tab.url) {
    try { tab = await chrome.tabs.get(tab.id); } catch (_) {}
  }
  const origin = getOrigin(tab?.url);
  if (!origin) {
    chrome.action.setBadgeBackgroundColor({ color: "#d93636", tabId: tab.id });
    chrome.action.setBadgeText({ tabId: tab.id, text: "!" });
    setTimeout(() => chrome.action.setBadgeText({ tabId: tab.id, text: "" }), 2000);
    return;
  }

  const { autoSites } = await chrome.storage.local.get("autoSites");
  const sites = autoSites || {};
  const turningOn = !sites[origin];

  if (turningOn) {
    sites[origin] = true;
    await chrome.storage.local.set({ autoSites: sites });
    try { await enableSite(origin); } catch (e) { console.warn("AI Detector enableSite:", e); }
    chrome.action.setBadgeBackgroundColor({ color: "#ff8a00", tabId: tab.id });
    chrome.action.setBadgeText({ tabId: tab.id, text: "ON" });
    chrome.action.setTitle({ tabId: tab.id, title: "AI Detector: ON — Click to turn off" });
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: FILES });
      await chrome.tabs.sendMessage(tab.id, { type: "startAuto" });
    } catch (e) {
      console.warn("AI Detector: cannot run on this page", e);
    }
  } else {
    delete sites[origin];
    tabCounts.delete(tab.id);
    await chrome.storage.local.set({ autoSites: sites });
    await disableSite(origin);
    try { await chrome.tabs.sendMessage(tab.id, { type: "stopAuto" }); } catch (_) {}
    chrome.action.setBadgeText({ tabId: tab.id, text: "" });
    chrome.action.setTitle({ tabId: tab.id, title: "AI Detector: OFF — Click to highlight AI posts in orange" });
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId.startsWith("aid-sens-")) {
    const val = Number(info.menuItemId.replace("aid-sens-", ""));
    if (val) await chrome.storage.local.set({ threshold: val });
    return;
  }
  if (!tab?.id || !getOrigin(tab.url)) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: FILES });
    if (info.menuItemId === "aid-check-selection") {
      await chrome.tabs.sendMessage(tab.id, { type: "analyzeSelection", text: info.selectionText || "" });
    } else if (info.menuItemId === "aid-scan-images") {
      await chrome.tabs.sendMessage(tab.id, { type: "scanImages" });
    }
  } catch (e) {
    console.warn("AI Detector: cannot run on this page", e);
  }
});

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status === "loading") {
    tabCounts.delete(tabId);
    syncBadge(tabId, tab?.url);
  } else if (change.status === "complete") {
    syncBadge(tabId, tab?.url);
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    syncBadge(tabId, tab?.url);
  } catch (_) {}
});

chrome.tabs.onRemoved.addListener((tabId) => tabCounts.delete(tabId));

chrome.storage.onChanged.addListener(async (ch) => {
  if (ch.threshold) {
    const val = ch.threshold.newValue || 50;
    try { chrome.contextMenus.update("aid-sens-" + val, { checked: true }, () => { void chrome.runtime.lastError; }); } catch (_) {}
  }
  if (ch.autoSites) {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id) syncBadge(tab.id, tab.url);
    } catch (_) {}
  }
});

chrome.runtime.onMessage.addListener((msg, sender, send) => {
  // Live count of AI-flagged blocks on the tab, shown on the toolbar icon.
  if (msg.type === "count" && sender.tab?.id != null) {
    const tabId = sender.tab.id;
    tabCounts.set(tabId, msg.n || 0);
    syncBadge(tabId, sender.tab.url);
    return;
  }

  if (msg.type === "enableSite") {
    enableSite(msg.origin).then(
      () => send({ ok: true }),
      (e) => send({ ok: false, error: String(e) })
    );
    return true;
  }

  if (msg.type === "disableSite") {
    disableSite(msg.origin).then(() => send({ ok: true }), () => send({ ok: true }));
    return true;
  }

  // Cross-origin image fetch for metadata inspection.
  if (msg.type === "fetchHead") {
    (async () => {
      try {
        const res = await fetch(msg.url, { credentials: "omit" });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const reader = res.body.getReader();
        const chunks = [];
        let total = 0;
        while (total < 524288) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value); total += value.length;
        }
        reader.cancel().catch(() => {});
        const all = new Uint8Array(total);
        let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
        send({ ok: true, bytes: Array.from(all) });
      } catch (e) {
        send({ ok: false, error: String(e) });
      }
    })();
    return true;
  }
});
