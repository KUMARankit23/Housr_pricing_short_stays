# One-time setup of the Camoufox collector on Windows. Safe to run again.
#
#   cd collectors\camoufox
#   powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\setup.ps1 -Python "C:\path\to\venv\Scripts\python.exe"
#
# 1. finds the Python that has camoufox (installs camoufox if it is missing, downloads its browser)
# 2. installs the Node part with the playwright-core version that matches Camoufox's Playwright
# 3. asks for the Apps Script URL and token if no .env is found (kept in collectors\camoufox\.env)
param([string]$Python = "")

# Native tools write warnings to stderr; failures are checked with $LASTEXITCODE below.
$ErrorActionPreference = "Continue"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

function Say($msg) { Write-Host "==> $msg" -ForegroundColor Cyan }

# --- Node
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Node.js 20+ is needed: https://nodejs.org" }
Say "Node $(node --version)"

# --- Python with camoufox
$candidates = @()
if ($Python) { $candidates += $Python }
if ($env:CAMOUFOX_PYTHON) { $candidates += $env:CAMOUFOX_PYTHON }
$candidates += @("python", "py -3", "python3")

function Invoke-Py([string]$py, [string[]]$pyArgs) {
  $parts = $py.Trim() -split "\s+"
  $exe = $parts[0]; $pre = @(); if ($parts.Length -gt 1) { $pre = $parts[1..($parts.Length - 1)] }
  & $exe @pre @pyArgs
}

$py = $null
foreach ($c in $candidates) {
  try {
    $v = Invoke-Py $c @("-c", "import sys; print(sys.version.split()[0])") 2>$null
    if ($LASTEXITCODE -eq 0 -and $v) { $py = $c; break }
  } catch { }
}
if (-not $py) { throw "No Python found. Install Python 3.10+ or pass -Python <path to python.exe>" }
Say "Python: $py"

Invoke-Py $py @("-c", "import camoufox") 2>$null
if ($LASTEXITCODE -ne 0) {
  Say "camoufox is not installed for this Python: installing it"
  Invoke-Py $py @("-m", "pip", "install", "-U", "camoufox[geoip]")
  if ($LASTEXITCODE -ne 0) { throw "pip install camoufox failed" }
}
Say "Making sure the Camoufox browser is downloaded (python -m camoufox fetch)"
Invoke-Py $py @("-m", "camoufox", "fetch")
if ($LASTEXITCODE -ne 0) { throw "python -m camoufox fetch failed" }

$pwVersion = (Invoke-Py $py @("-c", "import importlib.metadata as m; print(m.version('playwright'))")).Trim()
Say "Camoufox uses Playwright $pwVersion"

# --- Node part, with the matching Playwright
Say "npm install"
npm install --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw "npm install failed" }
$nodePw = (node -p "require('playwright-core/package.json').version").Trim()
if ($nodePw -ne $pwVersion) {
  Say "Installing playwright-core@$pwVersion to match Camoufox (was $nodePw)"
  npm install --no-audit --no-fund --no-save "playwright-core@$pwVersion"
  if ($LASTEXITCODE -ne 0) { throw "npm install playwright-core@$pwVersion failed" }
}

# --- Remember the Python for later runs
New-Item -ItemType Directory -Force -Path (Join-Path $Root "state") | Out-Null
@{ python = $py } | ConvertTo-Json | Set-Content -Encoding UTF8 (Join-Path $Root "state\config.json")

# --- Apps Script settings
$localEnv = Join-Path $Root ".env"
$backendEnv = Join-Path $Root "..\..\backend\.env"
if ((Test-Path $localEnv) -or (Test-Path $backendEnv)) {
  Say "Apps Script settings: using $(if (Test-Path $localEnv) { $localEnv } else { (Resolve-Path $backendEnv) })"
} else {
  Say "No .env found. Enter the Apps Script web app details (same as the extension's Settings)."
  $url = (Read-Host "APPS_SCRIPT_URL (https://script.google.com/macros/s/.../exec, or the AKfycb... deployment id)").Trim()
  if ($url -match '^AKfy[A-Za-z0-9_-]{20,}$') { $url = "https://script.google.com/macros/s/$url/exec" }
  if ($url -notmatch '^https://') { throw "That is not a web app URL. Run setup again and paste the full https://script.google.com/macros/s/.../exec address." }
  $tok = Read-Host "APPS_SCRIPT_TOKEN" -AsSecureString
  $plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($tok))
  "APPS_SCRIPT_URL=$url`r`nAPPS_SCRIPT_TOKEN=$plain`r`n" | Set-Content -Encoding UTF8 $localEnv
  Say "Saved to $localEnv (git-ignored)"
}

Say "Done. Try a dry run (reads real pages, saves nothing):"
Write-Host "    npm run collect -- --dry-run --scope own --limit 5 --verbose"
