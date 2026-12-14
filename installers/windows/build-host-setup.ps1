param(
  [string]$MakeNsis = 'makensis.exe',
  [string]$ExtensionId = 'gpoahokcbbpjnbmggoblbnpoflalambn'
)

$ErrorActionPreference = 'Stop'
$compiler = (Get-Command $MakeNsis -CommandType Application -ErrorAction Stop).Source
$projectRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path

Push-Location $projectRoot
try {
  $target = & go env GOOS GOARCH
  if ($LASTEXITCODE -ne 0 -or ($target -join '/') -ne 'windows/amd64') {
    throw 'Build the x64 setup with GOOS=windows and GOARCH=amd64.'
  }
  if ($ExtensionId -notmatch '^[a-p]{32}$') {
    throw 'ExtensionId must be the 32-character Chrome Web Store extension ID.'
  }
  & pnpm run build:host
  if ($LASTEXITCODE -ne 0) { throw 'Native Host build failed.' }

  $manifest = Get-Content -LiteralPath 'apps/extension/manifest.json' -Raw | ConvertFrom-Json
  $output = Join-Path $projectRoot "dist\BrowserSpace-LocalHost-$($manifest.version)-windows-x64-setup.exe"
  & $compiler /WX /INPUTCHARSET UTF8 "/DSETUP_OUTPUT=$output" "/DSETUP_EXTENSION_ID=$ExtensionId" (Join-Path $PSScriptRoot 'setup-host.nsi')
  if ($LASTEXITCODE -ne 0) { throw 'NSIS build failed.' }
  $stable = Join-Path $projectRoot 'dist\BrowserSpace-LocalHost-windows-x64-setup.exe'
  Copy-Item -LiteralPath $output -Destination $stable -Force
  Get-Item -LiteralPath $output
  Get-Item -LiteralPath $stable
} finally {
  Pop-Location
}
