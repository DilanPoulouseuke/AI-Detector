import { env, pipeline } from "./vendor/transformers/transformers.min.js";

const MODEL_ID = "onnx-community/tmr-ai-text-detector-ONNX";

// Suppress Chromium's harmless Windows WebGPU warning (crbug.com/369219127) since we run on WASM.
if (navigator.gpu?.requestAdapter) {
  const orig = navigator.gpu.requestAdapter.bind(navigator.gpu);
  navigator.gpu.requestAdapter = (opts) => {
    if (opts && "powerPreference" in opts) {
      const { powerPreference: _, ...rest } = opts;
      return orig(rest);
    }
    return orig(opts);
  };
}

const wasmBase = chrome.runtime.getURL("vendor/transformers/");
env.backends.onnx.wasm.wasmPaths = {
  mjs: wasmBase + "ort-wasm-simd-threaded.asyncify.mjs",
  wasm: wasmBase + "ort-wasm-simd-threaded.asyncify.wasm"
};
env.backends.onnx.wasm.numThreads = 1;
env.allowLocalModels = false;
env.useBrowserCache = true;
env.useWasmCache = false; // WASM files are already local under chrome-extension:// (Cache API only supports http/https)
if (env.backends?.onnx?.webgpu) delete env.backends.onnx.webgpu.powerPreference;

let classifierPromise = null;
let inferChain = Promise.resolve();
let modelState = { status: "idle", progress: 0, error: null };
let lastBroadcastPct = -1;

function broadcast(state) {
  modelState = state;
  try {
    chrome.runtime.sendMessage({ type: "modelStatus", ...state }).catch(() => {});
  } catch (_) {}
}

function getClassifier() {
  if (!classifierPromise) {
    broadcast({ status: "loading", progress: 0, error: null });
    classifierPromise = pipeline("text-classification", MODEL_ID, {
      dtype: "q8",
      device: "wasm",
      progress_callback: (info) => {
        if (info?.status === "progress" && typeof info.progress === "number") {
          const pct = Math.round(info.progress);
          if (pct !== lastBroadcastPct && (pct % 5 === 0 || pct === 100)) {
            lastBroadcastPct = pct;
            broadcast({ status: "loading", progress: pct, error: null });
          }
        } else if (info?.status === "ready") {
          broadcast({ status: "ready", progress: 100, error: null });
        }
      }
    }).then((clf) => {
      broadcast({ status: "ready", progress: 100, error: null });
      return clf;
    }).catch((err) => {
      classifierPromise = null;
      const msg = String(err?.message || err);
      broadcast({ status: "error", progress: 0, error: msg });
      throw err;
    });
  }
  return classifierPromise;
}

function prepareInput(text) {
  // Trim trailing hashtag clusters so the neural classifier scores prose rather than tag spam.
  return String(text || "")
    .replace(/(?:\s+#[A-Za-z0-9_]+){3,}\s*$/u, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1800);
}

async function classify(text) {
  const input = prepareInput(text);
  if (!input) return { ok: false, error: "Empty text" };
  const clf = await getClassifier();
  const run = async () => {
    const out = await clf(input, { top_k: null, truncation: true });
    const list = Array.isArray(out) ? out : [out];
    const aiEntry = list.find((r) => /^(ai|chatgpt|fake|machine|label_1)$/i.test(String(r.label || "")));
    const humanEntry = list.find((r) => /^(human|real|label_0)$/i.test(String(r.label || "")));
    const aiScore = aiEntry ? aiEntry.score : humanEntry ? 1 - humanEntry.score : 0;
    return {
      ok: true,
      aiProb: Math.max(0, Math.min(100, Math.round(aiScore * 100))),
      model: MODEL_ID
    };
  };
  const task = inferChain.then(run, run);
  inferChain = task.catch(() => {});
  return task;
}

chrome.runtime.onMessage.addListener((msg, _sender, send) => {
  if (msg?.target !== "offscreen") return;
  (async () => {
    try {
      if (msg.type === "status") {
        send({ ok: true, ...modelState });
      } else if (msg.type === "warmup") {
        await getClassifier();
        send({ ok: true, ...modelState });
      } else if (msg.type === "classify") {
        send(await classify(msg.text));
      } else {
        send({ ok: false, error: "Unknown offscreen message" });
      }
    } catch (e) {
      send({ ok: false, error: String(e?.message || e) });
    }
  })();
  return true;
});
