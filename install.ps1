$ErrorActionPreference = "Stop"

# Fail early with a clear message instead of relying on the hook's PATH at runtime.
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw "Node.js >= 20 not found on PATH. Install it from https://nodejs.org, then reopen Antigravity so it picks up the updated PATH."
}

$dest = Join-Path $env:USERPROFILE ".gemini\config\plugins\agent-guard"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dest) | Out-Null
if (Test-Path (Join-Path $dest ".git")) {
  git -C $dest pull --ff-only
} else {
  if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
  git clone --depth 1 https://github.com/Echoqili/agent-guard.git $dest
}
node (Join-Path $dest "scripts\guard.test.mjs")
Write-Host "Installed agent-guard -> $dest" -ForegroundColor Green
