# ReqGen quick update maker (Windows). Run MAKE_QUICK_UPDATE.bat, not this file.
# 6.4.1: builds the app screens and packs them as a quick update (no new APK, no signing key needed).
# Phones with app 4.3.0 or newer take it by themselves.
$ErrorActionPreference = "Stop"
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
function Say($t)  { Write-Host "  $t" -ForegroundColor Cyan }
function Good($t) { Write-Host "  $t" -ForegroundColor Green }
function Stop-Red($t) { Write-Host ""; Write-Host "  STOPPED: $t" -ForegroundColor Red; Write-Host "  Send a photo of this screen on WhatsApp 0803 119 7746." -ForegroundColor Red; exit 1 }
try {
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    $node = Get-ChildItem -Path (Join-Path $env:USERPROFILE "BarderianTools") -Directory -Filter "node-v22*" -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $node) { Stop-Red "Node is not on this laptop. Run MAKE_APP.bat once first (it sets everything up)." }
    $env:Path = "$($node.FullName);$env:Path"
  }
  $props = @{}
  Get-Content (Join-Path $Here "version.properties") | Where-Object { $_ -match "=" -and $_ -notmatch "^#" } | ForEach-Object { $k, $v = $_ -split "=", 2; $props[$k.Trim()] = $v.Trim() }
  $ver = $props["REQGEN_SCREENS_VERSION"]
  if (-not $ver) { Stop-Red "version.properties has no REQGEN_SCREENS_VERSION line." }
  Say "Building the app screens $ver (mobile\app) ..."
  Set-Location (Join-Path $Here "app")
  & npm ci --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { Stop-Red "npm could not get the parts for the app screens." }
  & npm run build
  if ($LASTEXITCODE -ne 0) { Stop-Red "The app screens did not build." }
  Set-Location $Here
  & node tools/make_bundle.mjs $ver
  if ($LASTEXITCODE -ne 0) { Stop-Red "The quick update could not be packed." }
  Good "Done. The zip and its SQL are in the mobile folder: ReqGen-screens-$ver.zip and ReqGen-screens-$ver.sql"
} catch { Stop-Red $_.Exception.Message }
