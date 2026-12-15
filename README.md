# AI Detector (Chrome extension)

Zero-interaction orange marker highlighting for AI-generated posts as you scroll. Everything runs locally in your browser.

## Install
1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select this folder.

## Use
1. Open any site (for example, `linkedin.com`).
2. Click the **AI Detector** icon in the Chrome toolbar once to turn it **ON** (`ON` orange badge).
3. All posts currently loaded on the page are checked; posts that look AI-generated get an orange marker highlight with an `AI %` pill. Newly loaded posts are checked as you scroll, and the toolbar icon shows a live count.
4. Click the toolbar icon again to turn highlighting **OFF** for that site.

### Extra options
- **Sensitivity**: Right-click the extension icon → **AI Sensitivity** (Strict / Balanced / Sensitive), or open Extension Options.
- **Selected text**: Select text on any page, right-click → **Check selected text for AI**.
- **Image metadata**: Right-click the extension icon or page → **Scan images for AI metadata**.

## How it works
- **Text**: Scores stock AI phrasing, uniform sentence length, formal transitions, contrast templates (`"not only… but also"`, `"it's not X, it's Y"`), em dashes, missing contractions, and social-post templates (emoji/numbered lists and engagement hooks).
- **Images**: Reads the first 512 KB of each image for AI provenance metadata (IPTC `trainedAlgorithmicMedia`, Stable Diffusion / ComfyUI / Midjourney / Firefly / Google AI tags, C2PA Content Credentials) and AI-tool filenames.

## Limits
Heuristics, not proof. Treat scores and orange highlights as a hint, never a verdict.
