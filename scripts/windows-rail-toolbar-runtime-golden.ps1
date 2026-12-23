param(
  [Parameter(Mandatory = $true)] [string] $LauncherPath,
  [ValidateSet('PROD','DEV')] [string] $Channel = 'PROD'
)

$ErrorActionPreference = 'Stop'
$launcher = (Resolve-Path -LiteralPath $LauncherPath).Path
$evidence = Join-Path (Get-Location) 'webview2-runtime-evidence'
New-Item -ItemType Directory -Path $evidence -Force | Out-Null
$marker = Join-Path $evidence ("webview2-$($Channel.ToLowerInvariant())-status.txt")
$probe = Join-Path $evidence ("webview2-$($Channel.ToLowerInvariant())-probe.txt")
Remove-Item -LiteralPath $marker -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $probe -Force -ErrorAction SilentlyContinue

$env:HNL_QLTC_WEBVIEW2_SMOKE_FILE = $marker
$env:HNL_QLTC_WEBVIEW2_PROBE_FILE = $probe
$process = $null
try {
  $process = Start-Process -FilePath $launcher -PassThru
  $deadline = (Get-Date).AddSeconds(65)
  while ((Get-Date) -lt $deadline) {
    if ($process.HasExited) {
      throw "Desktop EXE exited before WebView2 became ready. ExitCode=$($process.ExitCode)"
    }
    if (Test-Path -LiteralPath $marker) {
      $status = (Get-Content -Raw -LiteralPath $marker).Trim()
      Write-Host "WebView2 smoke marker: $status"
      if ($status.StartsWith('FAIL|')) { if (Test-Path (Join-Path $evidence 'rounded-corner-diagnostic.txt')) { Get-Content (Join-Path $evidence 'rounded-corner-diagnostic.txt') | Write-Host }; throw "Embedded WebView2 initialization failed: $status" }
      if ($status.StartsWith('READY|')) { break }
    }
    Start-Sleep -Milliseconds 500
  }

  if (-not (Test-Path -LiteralPath $marker)) { throw 'Timed out waiting for embedded WebView2 READY marker.' }
  $final = (Get-Content -Raw -LiteralPath $marker).Trim()
  if (-not $final.StartsWith('READY|')) { throw "Unexpected WebView2 marker: $final" }
  if ($Channel -ne 'DEV' -or $final -notmatch '\|RAIL_LAYOUT_OK\|BUTTONS_OK\|HIT_OK\|COMPACT_OK\|MENU_OK\|SEAM_ZOOM_OK\|DOM_PIXELS_OK\|TRANSPARENT_PIXELS_OK\|ROUNDED_GROUP_OK\|SCROLLBAR_GAP_OK\|SCROLLBAR_CLICK_OK\|LOCAL_SCAN_MENU_OK\|LOCAL_SCAN_HOME_OK\|LOCAL_SCAN_RESIZE_OK\|TAB_STABLE_OK\|GAP=\d+\|GUTTER=\d+\|CSS=\d+\|RAIL=0\|PID=') { throw "DEV rail toolbar layout or hit-test evidence missing: $final" }

  $probeDeadline = (Get-Date).AddSeconds(25)
  $popupReady = $false
  $downloadReady = $false
  while ((Get-Date) -lt $probeDeadline) {
    if ($process.HasExited) {
      throw "Desktop EXE exited before WebView2 popup/download probes completed. ExitCode=$($process.ExitCode)"
    }
    if (Test-Path -LiteralPath $probe) {
      $probeText = Get-Content -Raw -LiteralPath $probe
      if ($probeText -match 'SCRIPT_FAIL\|') { throw "Embedded WebView2 probe script failed: $probeText" }
      $popupReady = $probeText -match 'POPUP_READY\|about:blank'
      $downloadReady = $probeText -match 'DOWNLOAD\|.*HNL-WebView2-Runtime-Probe'
      if ($popupReady -and $downloadReady) { break }
    }
    Start-Sleep -Milliseconds 400
  }
  if (-not $popupReady) {
    if (Test-Path -LiteralPath $probe) { Write-Host ('WebView2 popup probe evidence: ' + (Get-Content -Raw -LiteralPath $probe)) }
    else { Write-Host 'WebView2 popup probe evidence: NO MARKER FILE' }
    throw 'Timed out waiting for same-environment embedded NewWindowRequested popup probe.'
  }
  if (-not $downloadReady) { throw 'Timed out waiting for DownloadStarting workspace-routing probe.' }

  $bridgeRoot = Join-Path $env:LOCALAPPDATA 'QLTCAnPhu\WebView2Bridge'
  $core = Get-ChildItem -LiteralPath $bridgeRoot -Recurse -File -Filter 'Microsoft.Web.WebView2.Core.dll' -ErrorAction SilentlyContinue | Select-Object -First 1
  $winForms = Get-ChildItem -LiteralPath $bridgeRoot -Recurse -File -Filter 'Microsoft.Web.WebView2.WinForms.dll' -ErrorAction SilentlyContinue | Select-Object -First 1
  $loader = Get-ChildItem -LiteralPath $bridgeRoot -Recurse -File -Filter 'WebView2Loader.dll' -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $core -or -not $winForms -or -not $loader) { throw 'Embedded WebView2 payload was not extracted from the single EXE.' }

  Copy-Item -LiteralPath $marker -Destination (Join-Path $evidence 'status.txt') -Force
  Copy-Item -LiteralPath $probe -Destination (Join-Path $evidence 'probe.txt') -Force
  @(
    "Launcher=$launcher",
    "Channel=$Channel",
    "Core=$($core.FullName)",
    "WinForms=$($winForms.FullName)",
    "Loader=$($loader.FullName)"
  ) | Set-Content -LiteralPath (Join-Path $evidence 'payload-paths.txt') -Encoding UTF8

  Write-Host 'WINDOWS EMBEDDED WEBVIEW2 RUNTIME GOLDEN PASS'
}
finally {
  if (Test-Path -LiteralPath $marker) { Copy-Item -LiteralPath $marker -Destination (Join-Path $evidence 'status.txt') -Force }
  if (Test-Path -LiteralPath $probe) { Copy-Item -LiteralPath $probe -Destination (Join-Path $evidence 'probe.txt') -Force }
  Remove-Item Env:HNL_QLTC_WEBVIEW2_SMOKE_FILE -ErrorAction SilentlyContinue
  Remove-Item Env:HNL_QLTC_WEBVIEW2_PROBE_FILE -ErrorAction SilentlyContinue
  if ($process -and -not $process.HasExited) {
    Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
    try { $process.WaitForExit(5000) } catch { }
  }
}
