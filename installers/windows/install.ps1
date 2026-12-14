[CmdletBinding(DefaultParameterSetName = 'Id')]
param(
  [Parameter(Mandatory = $true, ParameterSetName = 'Id')]
  [ValidatePattern('^[a-p]{32}$')][string]$ExtensionId,
  [Parameter(Mandatory = $true, ParameterSetName = 'Directory')]
  [string]$ExtensionDirectory,
  [string]$HostBinary,
  [switch]$SkipBuild
)
$ErrorActionPreference = 'Stop'
if ($ExtensionDirectory) {
  $directory = (Resolve-Path -LiteralPath $ExtensionDirectory).ProviderPath
  $extensionManifest = Get-Content -LiteralPath (Join-Path $directory 'manifest.json') -Raw | ConvertFrom-Json
  if ($extensionManifest.key) { throw 'Use -ExtensionId for an extension with a manifest key.' }
  # Chromium hashes the Windows unpacked path as UTF-16LE with an uppercase drive letter.
  $directory = $directory.Substring(0,1).ToUpperInvariant() + $directory.Substring(1)
  $sha256 = [System.Security.Cryptography.SHA256]::Create()
  try { $digest = $sha256.ComputeHash([System.Text.Encoding]::Unicode.GetBytes($directory)) }
  finally { $sha256.Dispose() }
  $ExtensionId = -join ($digest[0..15] | ForEach-Object { [char](97 + ($_ -shr 4)); [char](97 + ($_ -band 15)) })
}
if ($HostBinary) {
  $sourceBinary = (Resolve-Path -LiteralPath $HostBinary).ProviderPath
} else {
  $projectRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
  $sourceBinary = Join-Path $projectRoot 'dist\native-host\workspace-local-host.exe'
  if (-not $SkipBuild) {
    Push-Location (Join-Path $projectRoot 'apps\native-host')
    try { & go build -trimpath -o $sourceBinary .; if ($LASTEXITCODE -ne 0) { throw 'Host 构建失败' } } finally { Pop-Location }
  }
}
if (-not (Test-Path -LiteralPath $sourceBinary)) { throw '缺少 Native Host 可执行程序' }
$installRoot = Join-Path $env:LOCALAPPDATA 'BrowserSpace'
$legacyRoot = Join-Path $env:LOCALAPPDATA 'TabSpace'
if ((Test-Path -LiteralPath $legacyRoot) -and -not (Test-Path -LiteralPath (Join-Path $installRoot 'apps.json'))) {
  if (Test-Path -LiteralPath (Join-Path $legacyRoot 'apps.json')) {
    Copy-Item -LiteralPath (Join-Path $legacyRoot 'apps.json') -Destination (Join-Path $installRoot 'apps.json') -Force
  }
}
New-Item -ItemType Directory -Path $installRoot -Force | Out-Null
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $installRoot '/inheritance:r' '/grant:r' "*${identity}:(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw '无法设置本地数据目录权限' }
# 版本目录允许更新二进制而不覆盖仍在运行的旧 manager；用 .NET 计算，避免依赖 Get-FileHash。
$sha256 = [System.Security.Cryptography.SHA256]::Create()
try { $digest = $sha256.ComputeHash([System.IO.File]::ReadAllBytes($sourceBinary)) }
finally { $sha256.Dispose() }
$hash = (-join ($digest | ForEach-Object { $_.ToString('x2') })).Substring(0,16)
$versionDirectory = Join-Path $installRoot $hash
New-Item -ItemType Directory -Path $versionDirectory -Force | Out-Null
$targetBinary = Join-Path $versionDirectory 'workspace-local-host.exe'
if (-not (Test-Path -LiteralPath $targetBinary)) { Copy-Item -LiteralPath $sourceBinary -Destination $targetBinary }
$originsPath = Join-Path $installRoot 'origins.json'
$originList = [System.Collections.Generic.List[string]]::new()
if (Test-Path -LiteralPath $originsPath) {
  $savedOrigins = Get-Content -LiteralPath $originsPath -Raw | ConvertFrom-Json
  foreach ($entry in @($savedOrigins)) {
    # 修复旧安装脚本在 Windows PowerShell 中写入的包装对象。
    $values = if ($entry -is [string]) { @($entry) } elseif ($null -ne $entry.value) { @($entry.value) } else { @() }
    foreach ($value in $values) {
      if ($value -is [string] -and $value -match '^chrome-extension://[a-p]{32}/$' -and -not $originList.Contains($value)) { $originList.Add($value) }
    }
  }
}
$origin = "chrome-extension://$ExtensionId/"
if (-not $originList.Contains($origin)) { $originList.Add($origin) }
[string[]]$origins = $originList.ToArray()
[System.IO.File]::WriteAllText($originsPath, (ConvertTo-Json -InputObject $origins), [System.Text.UTF8Encoding]::new($false))
& $targetBinary --shutdown
Start-Sleep -Milliseconds 150
& $targetBinary --initialize
if ($LASTEXITCODE -ne 0) { throw 'Native Host initialization failed.' }
$manifest = @{name='dev.workspace.local_host';description='BrowserSpace Native Host';path=$targetBinary;type='stdio';allowed_origins=$origins}
$manifestPath = Join-Path $installRoot 'native-host.json'
[System.IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json -Depth 5), [System.Text.UTF8Encoding]::new($false))
$registryPath = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\dev.workspace.local_host'
New-Item -Path $registryPath -Force | Out-Null
Set-Item -LiteralPath $registryPath -Value $manifestPath
Write-Output "本地组件已安装，扩展 ID：$ExtensionId"
