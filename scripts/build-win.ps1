param(
  [switch]$SelfContained
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

Write-Host "1/2 Building frontend bundle -> src/LanTransfer.Native/wwwroot ..."
Push-Location (Join-Path $Root "frontend")
if (-not (Test-Path "node_modules")) {
  npm install
}
npm run build
Pop-Location

Write-Host "2/2 Publishing native Windows x64 executable ..."
$OutDir = if ($SelfContained) { Join-Path $Root "release\win-x64-standalone" } else { Join-Path $Root "release\win-x64" }
$ScArg = if ($SelfContained) { "true" } else { "false" }

dotnet publish (Join-Path $Root "src\LanTransfer.Native\LanTransfer.Native.csproj") `
  -c Release `
  -r win-x64 `
  --self-contained $ScArg `
  -o $OutDir

Write-Host "Done! Native Windows app ready at: $OutDir\Trater.exe"
