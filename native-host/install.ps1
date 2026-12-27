# 為目前的使用者安裝 FigPeek 本機小幫手（Windows 的 Firefox）。
# 建議直接雙擊 install.cmd。用法：install.ps1 [-ExtensionId <ID>]
param([string]$ExtensionId = "figpeek@figpeek.local")
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

function Find-Python {
  foreach ($cmd in @(@("py", "-3"), @("python"), @("python3"))) {
    if (-not (Get-Command $cmd[0] -ErrorAction SilentlyContinue)) { continue }
    $extra = @($cmd | Select-Object -Skip 1)
    # The path may contain non-ASCII characters (the user name). Python and
    # PowerShell 5.1 use different code pages by default, so Python writes UTF-8
    # bytes (which PYTHONIOENCODING cannot change) and PowerShell reads UTF-8.
    $encoding = [Console]::OutputEncoding
    try {
      [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
      $out = & $cmd[0] @extra -c "import sys; sys.stdout.buffer.write((sys.executable if sys.version_info >= (3, 8) else '').encode('utf-8'))" 2>$null
    } catch { continue }
    finally { [Console]::OutputEncoding = $encoding }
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

# cmd.exe reads a .bat in the console code page. Write %LOCALAPPDATA% instead of
# a path that contains the user name; if non-ASCII characters remain, write the
# file as UTF-8 and switch the code page first.
$pyInBat = $py
if ($py.StartsWith($env:LOCALAPPDATA, [System.StringComparison]::OrdinalIgnoreCase)) {
  $pyInBat = "%LOCALAPPDATA%" + $py.Substring($env:LOCALAPPDATA.Length)
}
$bat = Join-Path $appDir "figpeek-host.bat"
$header = "@echo off`r`n"
if ($pyInBat -match '[^\x00-\x7F]') { $header += "chcp 65001 >nul`r`n" }
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($bat, "$header`"$pyInBat`" `"%~dp0figpeek_host.py`" %*`r`n", $utf8NoBom)

$manifestPath = Join-Path $appDir "figpeek_host.json"
$manifest = [ordered]@{
  name = "figpeek_host"
  description = "FigPeek: read local PDF files for the FigPeek extension"
  path = $bat
  type = "stdio"
  allowed_extensions = @($ExtensionId)
}
[System.IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json), $utf8NoBom)

$key = "HKCU:\Software\Mozilla\NativeMessagingHosts\figpeek_host"
New-Item -Path $key -Force | Out-Null
Set-Item -Path $key -Value $manifestPath

Write-Host "已安裝 FigPeek 本機小幫手：" -ForegroundColor Green
Write-Host "  程式：$appDir"
Write-Host "  Python：$py"
Write-Host "  只允許 $ExtensionId 使用。重新開啟本機 PDF 即可。"
