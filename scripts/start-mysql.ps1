$ErrorActionPreference = 'Stop'

$mysqlBase = 'C:\Program Files\MySQL\MySQL Server 8.4'
$mysqld = Join-Path $mysqlBase 'bin\mysqld.exe'
$dataRoot = Join-Path $env:LOCALAPPDATA 'WYE-Task-Platform'
$dataDir = Join-Path $dataRoot 'mysql-data'
$logFile = Join-Path $dataRoot 'mysql-error.log'

if (-not (Test-Path -LiteralPath $mysqld)) {
  throw 'MySQL 8.4 is not installed. Install Oracle.MySQL with winget first.'
}

New-Item -ItemType Directory -Path $dataRoot -Force | Out-Null

if (-not (Test-Path -LiteralPath (Join-Path $dataDir 'mysql'))) {
  New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
  & $mysqld --initialize-insecure --basedir="$mysqlBase" --datadir="$dataDir"
  if ($LASTEXITCODE -ne 0) { throw 'MySQL data directory initialization failed.' }
}

$listening = Get-NetTCPConnection -LocalPort 3306 -State Listen -ErrorAction SilentlyContinue
if ($listening) {
  Write-Output 'MySQL is already listening on 127.0.0.1:3306.'
  exit 0
}

$arguments = @(
  "--basedir=$mysqlBase"
  "--datadir=$dataDir"
  '--port=3306'
  '--bind-address=127.0.0.1'
  '--mysqlx=0'
  "--log-error=$logFile"
)

Write-Output 'Starting MySQL on 127.0.0.1:3306...'
& $mysqld @arguments
exit $LASTEXITCODE
