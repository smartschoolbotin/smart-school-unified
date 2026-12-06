# Creates a clean Chrome Web Store .zip containing ONLY extension runtime files
$root = "E:\Smart-School-Unified-Bot"
$dist = Join-Path $root "dist_webstore"
$zipPath = Join-Path $root "SmartSchoolUnified_WebStore.zip"

if (Test-Path $dist) { Remove-Item $dist -Recurse -Force }
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
New-Item -ItemType Directory -Path $dist -Force | Out-Null

$includeItems = @("manifest.json", "background.js", "assets", "config", "core", "portals", "sidepanel")
foreach ($item in $includeItems) {
  $src = Join-Path $root $item
  if (Test-Path $src) {
    Copy-Item -Path $src -Destination $dist -Recurse -Force
  }
}

Compress-Archive -Path "$dist\*" -DestinationPath $zipPath -Force
Remove-Item $dist -Recurse -Force
Get-Item $zipPath | Select-Object Name, Length
