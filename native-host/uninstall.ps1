# 移除 FigPeek 本機小幫手（Windows）。
$ErrorActionPreference = "Stop"
$key = "HKCU:\Software\Mozilla\NativeMessagingHosts\figpeek_host"
if (Test-Path $key) { Remove-Item -Path $key -Force }
$appDir = Join-Path $env:LOCALAPPDATA "FigPeek"
if (Test-Path -LiteralPath $appDir) { Remove-Item -LiteralPath $appDir -Recurse -Force }
Write-Host "已移除 FigPeek 本機小幫手。" -ForegroundColor Green
