$ErrorActionPreference = "Stop"
$dest = Join-Path $PSScriptRoot "vendor\transformers"
$files = @(
  "transformers.min.js",
  "ort-wasm-simd-threaded.asyncify.mjs",
  "ort-wasm-simd-threaded.asyncify.wasm"
)
if (($files | Where-Object { -not (Test-Path (Join-Path $dest $_)) }).Count -eq 0) {
  Write-Host "Transformers.js and ONNX runtime files already present in $dest"
  exit 0
}
New-Item -ItemType Directory -Force -Path $dest | Out-Null

$tfTmp = Join-Path $env:TEMP "transformers-4.3.2.tgz"
$ortTmp = Join-Path $env:TEMP "ort-web-1.31.0-dev.tgz"
Write-Host "Downloading @huggingface/transformers@4.3.2..."
curl.exe -sL "https://registry.npmjs.org/@huggingface/transformers/-/transformers-4.3.2.tgz" -o $tfTmp
tar -xzf $tfTmp -C $env:TEMP "package/dist/transformers.min.js"
Copy-Item -Force (Join-Path $env:TEMP "package\dist\transformers.min.js") (Join-Path $dest "transformers.min.js")

Write-Host "Downloading onnxruntime-web WASM runtime..."
curl.exe -sL "https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.31.0-dev.20260914-8d85527a0.tgz" -o $ortTmp
tar -xzf $ortTmp -C $env:TEMP "package/dist/ort-wasm-simd-threaded.asyncify.mjs" "package/dist/ort-wasm-simd-threaded.asyncify.wasm"
Copy-Item -Force (Join-Path $env:TEMP "package\dist\ort-wasm-simd-threaded.asyncify.mjs") (Join-Path $dest "ort-wasm-simd-threaded.asyncify.mjs")
Copy-Item -Force (Join-Path $env:TEMP "package\dist\ort-wasm-simd-threaded.asyncify.wasm") (Join-Path $dest "ort-wasm-simd-threaded.asyncify.wasm")

Remove-Item -Force $tfTmp, $ortTmp -ErrorAction SilentlyContinue
Write-Host "Done: $dest"
