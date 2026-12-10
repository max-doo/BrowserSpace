param()

$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path

Push-Location $projectRoot
try {
  & pnpm run build
  if ($LASTEXITCODE -ne 0) { throw 'Extension build failed.' }

  $manifest = Get-Content -LiteralPath 'dist/extension/manifest.json' -Raw | ConvertFrom-Json
  $output = Join-Path $projectRoot "dist\BrowserSpace-$($manifest.version).zip"
  if (Test-Path -LiteralPath $output) { Remove-Item -LiteralPath $output -Force }
  Compress-Archive -Path 'dist/extension/*' -DestinationPath $output -CompressionLevel Optimal
  Get-Item -LiteralPath $output
} finally {
  Pop-Location
}
