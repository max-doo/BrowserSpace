param(
  [Parameter(Mandatory = $true)][ValidatePattern('^[a-p]{32}$')][string]$ExtensionId,
  [switch]$SkipBuild
)
$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
$sourceBinary = Join-Path $projectRoot 'dist\native-host\workspace-local-host.exe'
if (-not $SkipBuild) {
  Push-Location (Join-Path $projectRoot 'apps\native-host')
  try { & go build -trimpath -o $sourceBinary .; if ($LASTEXITCODE -ne 0) { throw 'Host 构建失败' } } finally { Pop-Location }
}
if (-not (Test-Path -LiteralPath $sourceBinary)) { throw '缺少 Native Host 可执行程序' }
$installRoot = Join-Path $env:LOCALAPPDATA 'WorkspaceLocalApps'
New-Item -ItemType Directory -Path $installRoot -Force | Out-Null
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $installRoot '/inheritance:r' '/grant:r' "*${identity}:(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw '无法设置本地数据目录权限' }
# 版本目录允许更新二进制而不覆盖仍在运行的旧 manager。
$hash = (Get-FileHash -LiteralPath $sourceBinary -Algorithm SHA256).Hash.Substring(0,16).ToLowerInvariant()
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
$manifest = @{name='dev.workspace.local_host';description='Workspace Local Apps';path=$targetBinary;type='stdio';allowed_origins=$origins}
$manifestPath = Join-Path $installRoot 'native-host.json'
[System.IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json -Depth 5), [System.Text.UTF8Encoding]::new($false))
$registryPath = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\dev.workspace.local_host'
New-Item -Path $registryPath -Force | Out-Null
Set-Item -LiteralPath $registryPath -Value $manifestPath
Write-Output "本地组件已安装，扩展 ID：$ExtensionId"
