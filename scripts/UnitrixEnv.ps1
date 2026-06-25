$script:UnitrixScriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

function Get-UnitrixProjectRoot {
  return (Resolve-Path (Join-Path $script:UnitrixScriptRoot '..')).Path
}

function Get-UnitrixEnv {
  param(
    [string]$Path = (Join-Path (Get-UnitrixProjectRoot) '.env')
  )

  $values = @{}
  if (-not (Test-Path -LiteralPath $Path)) {
    return $values
  }

  foreach ($line in Get-Content -LiteralPath $Path) {
    $trimmed = $line.Trim()
    if (-not $trimmed -or $trimmed.StartsWith('#')) { continue }
    $separator = $trimmed.IndexOf('=')
    if ($separator -lt 1) { continue }
    $key = $trimmed.Substring(0, $separator).Trim()
    $value = $trimmed.Substring($separator + 1).Trim()
    if (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'"))) {
      $value = $value.Substring(1, $value.Length - 2)
    }
    $values[$key] = $value
  }

  return $values
}

function Get-UnitrixEnvValue {
  param(
    [Parameter(Mandatory = $true)][hashtable]$Values,
    [Parameter(Mandatory = $true)][string]$Key,
    [string]$Default = ''
  )

  if ($Values.ContainsKey($Key) -and $Values[$Key] -ne '') {
    return $Values[$Key]
  }

  return $Default
}

function Get-UnitrixMysqlTool {
  param([Parameter(Mandatory = $true)][string]$ToolName)

  $mysqlBase = 'C:\Program Files\MySQL\MySQL Server 8.4'
  $toolPath = Join-Path $mysqlBase "bin\$ToolName"
  if (-not (Test-Path -LiteralPath $toolPath)) {
    throw "MySQL tool not found: $toolPath"
  }
  return $toolPath
}
