param(
  [string]$OutputDir = ''
)

$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'UnitrixEnv.ps1')

if (-not $OutputDir) {
  $OutputDir = Join-Path (Get-UnitrixProjectRoot) '.local\backups'
}

$envValues = Get-UnitrixEnv
$dbHost = Get-UnitrixEnvValue -Values $envValues -Key 'DB_HOST' -Default 'localhost'
$dbPort = Get-UnitrixEnvValue -Values $envValues -Key 'DB_PORT' -Default '3306'
$dbName = Get-UnitrixEnvValue -Values $envValues -Key 'DB_NAME' -Default 'wye_task_platform'
$dbUser = Get-UnitrixEnvValue -Values $envValues -Key 'DB_USER' -Default 'root'
$dbPassword = Get-UnitrixEnvValue -Values $envValues -Key 'DB_PASSWORD' -Default ''
$mysqldump = Get-UnitrixMysqlTool -ToolName 'mysqldump.exe'

New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$outputFile = Join-Path $OutputDir "$dbName-$timestamp.sql"

try {
  $env:MYSQL_PWD = $dbPassword
  & $mysqldump `
    "--host=$dbHost" `
    "--port=$dbPort" `
    "--user=$dbUser" `
    '--single-transaction' `
    '--routines' `
    '--triggers' `
    '--no-tablespaces' `
    '--databases' `
    $dbName `
    "--result-file=$outputFile"

  if ($LASTEXITCODE -ne 0) {
    throw "mysqldump failed with exit code $LASTEXITCODE."
  }

  Write-Output "Backup created: $outputFile"
} finally {
  Remove-Item Env:\MYSQL_PWD -ErrorAction SilentlyContinue
}
