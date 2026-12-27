# install.ps1 must find a Python whose path has non-ASCII characters
# (a non-ASCII Windows user name, for a per-user Python). Windows only.
$ErrorActionPreference = "Stop"
$installer = Join-Path $PSScriptRoot "..\native-host\install.ps1"
$ast = [System.Management.Automation.Language.Parser]::ParseFile($installer, [ref]$null, [ref]$null)
$function = $ast.Find({
    $args[0] -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $args[0].Name -eq "Find-Python"
  }, $true)
Invoke-Expression $function.Extent.Text

# Built from code points so this file stays ASCII: "Jos<e-acute>" and three CJK characters.
$name = "figpeek-Jos$([char]0xE9)-$([char]0x738B)$([char]0x5C0F)$([char]0x660E)-$PID"
$dir = Join-Path $env:TEMP $name
python -m venv --without-pip $dir
if ($LASTEXITCODE -ne 0) { throw "could not create the virtual environment" }
$script:venvPython = Join-Path $dir "Scripts\python.exe"
# Stand in for the "py" launcher, which Find-Python asks first.
function py { $rest = @($args | Where-Object { $_ -ne "-3" }); & $script:venvPython @rest }

try {
  $found = Find-Python
  if (-not $found -or -not $found.Contains($name) -or -not (Test-Path -LiteralPath $found)) {
    throw "Find-Python returned '$found', expected a path inside '$dir'"
  }
  Write-Host "ok  Find-Python: $found"
} finally {
  Remove-Item -LiteralPath $dir -Recurse -Force
}
