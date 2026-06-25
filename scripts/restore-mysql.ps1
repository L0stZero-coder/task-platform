param(
  [Parameter(Mandatory = $true)]
  [string]$BackupFile,

  [switch]$Force
)

$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'UnitrixEnv.ps1')

if (-not $Force) {
  throw 'Restore is intentionally guarded. Re-run with -Force after confirming this backup should replace the current database.'
}

$resolvedBackup = (Resolve-Path -LiteralPath $BackupFile).Path
$envValues = Get-UnitrixEnv
$dbHost = Get-UnitrixEnvValue -Values $envValues -Key 'DB_HOST' -Default 'localhost'
$dbPort = Get-UnitrixEnvValue -Values $envValues -Key 'DB_PORT' -Default '3306'
$dbUser = Get-UnitrixEnvValue -Values $envValues -Key 'DB_USER' -Default 'root'
$dbPassword = Get-UnitrixEnvValue -Values $envValues -Key 'DB_PASSWORD' -Default ''
$mysql = Get-UnitrixMysqlTool -ToolName 'mysql.exe'
$sourcePath = $resolvedBackup.Replace('\', '/').Replace('"', '\"')

try {
  $env:MYSQL_PWD = $dbPassword
  "SOURCE `"$sourcePath`";" | & $mysql "--host=$dbHost" "--port=$dbPort" "--user=$dbUser"
  if ($LASTEXITCODE -ne 0) {
    throw "mysql restore failed with exit code $LASTEXITCODE."
  }

  Write-Output "Restore completed from: $resolvedBackup"
} finally {
  Remove-Item Env:\MYSQL_PWD -ErrorAction SilentlyContinue
}
