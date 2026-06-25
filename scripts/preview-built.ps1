$ErrorActionPreference = 'Stop'

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path

Push-Location $projectRoot
try {
  npm run build
  $env:SERVE_CLIENT = 'true'
  if (-not $env:NODE_ENV) {
    $env:NODE_ENV = 'production-preview'
  }
  npm start
} finally {
  Pop-Location
}
