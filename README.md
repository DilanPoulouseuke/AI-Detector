# AI Highlighter for LinkedIn

Click the toolbar icon once to turn it on (orange `ON` badge). From then on, AI-written paragraphs on LinkedIn are highlighted in orange as the page loads and as you scroll. Click the icon again to turn it off. No scores, no panels, no settings.

## Install
1. If you cloned from GitHub, run `.\setup.ps1` once in PowerShell to download `transformers.min.js` and the ONNX WASM files into `vendor/transformers/`.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. **Load unpacked** and pick this folder.
4. Open `linkedin.com`, click the icon, and scroll.

## How it works (Two-stage local detection)
- **Stage 1 — Instant linguistic stylometry** ([text-analyzer.js](text-analyzer.js)): Runs in <1 ms on each 20+ word block, scoring contrast & tricolon syntax (`A, B, and C`, `"not X, it's Y"`), sentence-length uniformity, abstract-noun density, formal/participle openers, lexical smoothness, and stock AI phrases — while discounting concrete/casual human text so formatting alone (emojis, bullets, line breaks) doesn't trigger false flags.
- **Stage 2 — Local neural AI detector** ([offscreen.js](offscreen.js)): Runs `onnx-community/tmr-ai-text-detector-ONNX` (8-bit quantized RoBERTa trained for low false-positive AI detection) locally inside an offscreen WebAssembly worker via bundled `@huggingface/transformers`. The ~120 MB model downloads once on first activation and caches in your browser; final verdicts combine **75% neural + 25% stylometry**.
- **DOM-safe highlighting** ([content.js](content.js)): Highlights text nodes via the browser's CSS Custom Highlight API (`::highlight(aid-ai)`), leaving LinkedIn's layout, images, and buttons untouched.
- **Private**: All analysis and neural inference run locally in your browser; no post text is ever sent to any detection server.

## Limits
AI detection is probabilistic, not proof. Very short posts/comments (under 20 words) are skipped. The first time you turn it on, the local neural model (~120 MB) downloads in the background; Stage 1 stylometry highlights immediately while the model caches.
