const $ = (id) => document.getElementById(id);

async function load() {
  try {
    const res = await chrome.storage.local.get(["threshold", "autoSites"]);
    const threshold = res?.threshold || 50;
    $("sens").value = String(threshold);
    renderSites(res?.autoSites || {});
  } catch (e) {
    $("sitesList").textContent = "Reload the extension in chrome://extensions (" + (e?.message || e) + ").";
  }
}

function renderSites(autoSites) {
  const sites = autoSites && typeof autoSites === "object" ? autoSites : {};
  const origins = Object.keys(sites).filter((k) => sites[k]);
  const list = $("sitesList");
  if (!origins.length) {
    list.textContent = "None yet. Open any site (e.g. linkedin.com) and click the AI Detector icon to start highlighting.";
    return;
  }
  list.innerHTML = "";
  for (const origin of origins) {
    const row = document.createElement("div");
    row.className = "site-row";
    const name = document.createElement("span");
    name.textContent = origin.replace(/^https?:\/\//, "");
    const btn = document.createElement("button");
    btn.className = "ghost";
    btn.textContent = "Turn off";
    btn.onclick = async () => {
      const v = await chrome.storage.local.get("autoSites");
      const next = v.autoSites || {};
      delete next[origin];
      await chrome.storage.local.set({ autoSites: next });
      await chrome.runtime.sendMessage({ type: "disableSite", origin });
      renderSites(next);
    };
    row.append(name, btn);
    list.appendChild(row);
  }
}

$("sens").onchange = () => chrome.storage.local.set({ threshold: +$("sens").value });
chrome.storage.onChanged.addListener((ch) => {
  if (ch.autoSites) renderSites(ch.autoSites.newValue || {});
  if (ch.threshold) $("sens").value = String(ch.threshold.newValue || 50);
});

load();
