param(
  [Parameter(Mandatory = $true)]
  [string]$MigrationFile
)

$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'UnitrixEnv.ps1')

$resolvedMigration = (Resolve-Path -LiteralPath $MigrationFile).Path
$envValues = Get-UnitrixEnv
$dbHost = Get-UnitrixEnvValue -Values $envValues -Key 'DB_HOST' -Default 'localhost'
$dbPort = Get-UnitrixEnvValue -Values $envValues -Key 'DB_PORT' -Default '3306'
$dbUser = Get-UnitrixEnvValue -Values $envValues -Key 'DB_USER' -Default 'root'
$dbPassword = Get-UnitrixEnvValue -Values $envValues -Key 'DB_PASSWORD'
$mysql = Get-UnitrixMysqlTool -ToolName 'mysql.exe'

try {
  $env:MYSQL_PWD = $dbPassword
  Get-Content -Raw -LiteralPath $resolvedMigration | & $mysql "--host=$dbHost" "--port=$dbPort" "--user=$dbUser"
  if ($LASTEXITCODE -ne 0) {
    throw "Migration failed with exit code $LASTEXITCODE."
  }
  Write-Output "Migration applied: $resolvedMigration"
} finally {
  Remove-Item Env:\MYSQL_PWD -ErrorAction SilentlyContinue
}
