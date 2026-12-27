# 為目前的使用者安裝 FigPeek 本機小幫手（Windows 的 Firefox）。
# 建議直接雙擊 install.cmd。用法：install.ps1 [-ExtensionId <ID>]
param([string]$ExtensionId = "figpeek@figpeek.local")
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

function Find-Python {
  foreach ($cmd in @(@("py", "-3"), @("python"), @("python3"))) {
    if (-not (Get-Command $cmd[0] -ErrorAction SilentlyContinue)) { continue }
    $extra = @($cmd | Select-Object -Skip 1)
    try {
      $out = & $cmd[0] @extra -c "import sys; print(sys.executable if sys.version_info >= (3, 8) else '')" 2>$null
    } catch { continue }
    $out = "$out".Trim()
    # "python" may be the Microsoft Store placeholder, which prints nothing.
    if ($out -and (Test-Path -LiteralPath $out)) { return $out }
  }
  return $null
}

$py = Find-Python
if (-not $py) {
  Write-Host "需要 Python 3.8 以上。請從 https://www.python.org/downloads/ 安裝後再執行一次。" -ForegroundColor Red
  exit 1
}

$appDir = Join-Path $env:LOCALAPPDATA "FigPeek"
New-Item -ItemType Directory -Force -Path $appDir | Out-Null
Copy-Item -LiteralPath (Join-Path $here "figpeek_host.py") -Destination $appDir -Force

# The .bat is read by cmd.exe in the OEM code page. Write %LOCALAPPDATA% instead
# of a path that contains the user name, so non-ASCII user names keep working.
$pyInBat = $py
if ($py.StartsWith($env:LOCALAPPDATA, [System.StringComparison]::OrdinalIgnoreCase)) {
  $pyInBat = "%LOCALAPPDATA%" + $py.Substring($env:LOCALAPPDATA.Length)
}
$bat = Join-Path $appDir "figpeek-host.bat"
$oem = [System.Text.Encoding]::GetEncoding([System.Globalization.CultureInfo]::CurrentCulture.TextInfo.OEMCodePage)
[System.IO.File]::WriteAllText($bat, "@echo off`r`n`"$pyInBat`" `"%~dp0figpeek_host.py`" %*`r`n", $oem)

$manifestPath = Join-Path $appDir "figpeek_host.json"
$manifest = [ordered]@{
  name = "figpeek_host"
  description = "FigPeek: read local PDF files for the FigPeek extension"
  path = $bat
  type = "stdio"
  allowed_extensions = @($ExtensionId)
}
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json), $utf8NoBom)

$key = "HKCU:\Software\Mozilla\NativeMessagingHosts\figpeek_host"
New-Item -Path $key -Force | Out-Null
Set-Item -Path $key -Value $manifestPath

Write-Host "已安裝 FigPeek 本機小幫手：" -ForegroundColor Green
Write-Host "  程式：$appDir"
Write-Host "  Python：$py"
Write-Host "  只允許 $ExtensionId 使用。重新開啟本機 PDF 即可。"
