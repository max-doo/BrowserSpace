param([string]$MakeNsis = 'makensis.exe')

$ErrorActionPreference = 'Stop'
$compiler = (Get-Command $MakeNsis -CommandType Application -ErrorAction Stop).Source
$projectRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path

Push-Location $projectRoot
try {
  $target = & go env GOOS GOARCH
  if ($LASTEXITCODE -ne 0 -or ($target -join '/') -ne 'windows/amd64') {
    throw 'Build the x64 setup with GOOS=windows and GOARCH=amd64.'
  }
  & pnpm run build
  if ($LASTEXITCODE -ne 0) { throw 'Extension build failed.' }
  & pnpm run build:host
  if ($LASTEXITCODE -ne 0) { throw 'Native Host build failed.' }

  $manifest = Get-Content -LiteralPath 'dist/extension/manifest.json' -Raw | ConvertFrom-Json
  if ($manifest.key) { throw 'The GitHub setup requires a path-based unpacked extension ID.' }
  $output = Join-Path $projectRoot "dist\BrowserSpace-$($manifest.version)-windows-x64-setup.exe"
  & $compiler /WX /INPUTCHARSET UTF8 "/DSETUP_OUTPUT=$output" (Join-Path $PSScriptRoot 'setup.nsi')
  if ($LASTEXITCODE -ne 0) { throw 'NSIS build failed.' }
  Get-Item -LiteralPath $output
} finally {
  Pop-Location
}
