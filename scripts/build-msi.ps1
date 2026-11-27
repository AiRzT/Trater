param(
  [switch]$FrameworkDependent
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

Write-Host "1/3 Building frontend bundle ..."
Push-Location (Join-Path $Root "frontend")
if (-not (Test-Path "node_modules")) {
  npm install
}
npm run build
Pop-Location

$SelfContained = if ($FrameworkDependent) { "false" } else { "true" }
$Suffix = if ($FrameworkDependent) { "win-x64-lite" } else { "win-x64" }
$PublishDir = Join-Path $Root "release\publish-$Suffix"
$MsiOut = Join-Path $Root "release\Trater-1.0.0-$Suffix.msi"
$IconPath = Join-Path $Root "src\LanTransfer.Native\Assets\app.ico"

if (Test-Path $PublishDir) {
  Remove-Item $PublishDir -Recurse -Force
}

Write-Host "2/3 Publishing native Windows binary (self-contained=$SelfContained) ..."
dotnet publish (Join-Path $Root "src\LanTransfer.Native\LanTransfer.Native.csproj") `
  -c Release `
  -r win-x64 `
  --self-contained $SelfContained `
  -o $PublishDir

Get-ChildItem $PublishDir -Filter "*.pdb" -Recurse | Remove-Item -Force -ErrorAction SilentlyContinue

Write-Host "3/3 Building Windows MSI installer via WiX ..."
Push-Location $Root
dotnet wix build `
  (Join-Path $Root "installer\LanTransfer.wxs") `
  -arch x64 `
  -d "PublishDir=$PublishDir" `
  -d "IconPath=$IconPath" `
  -o $MsiOut
Pop-Location

$mb = [math]::Round(((Get-Item $MsiOut).Length / 1MB), 2)
Write-Host "Installer built successfully: $MsiOut ($mb MB)"
