param(
  [switch]$IncludeInfra
)

$ErrorActionPreference = 'Continue'
$Root = Split-Path -Parent $PSScriptRoot

Write-Host 'Stopping local Developer Cloud Node.js daemons...'
$Patterns = @(
  'apps\api\dist\main.js',
  'apps\worker\dist\main.js',
  'apps\runtime-agent\dist\main.js',
  'apps\build-agent\dist\main.js',
  'next start -p 3000'
)

$procs = Get-CimInstance Win32_Process | Where-Object {
  $cmd = $_.CommandLine
  $cmd -and ($Patterns | Where-Object { $cmd -like "*$_*" })
}

if ($procs) {
  foreach ($p in $procs) {
    Write-Host "  - Stopping PID $($p.ProcessId): $($p.CommandLine)"
    Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
  }
} else {
  Write-Host '  - No matching local Node.js daemon processes found.'
}

if ($IncludeInfra) {
  $EnvFile = Join-Path $Root '.env'
  Write-Host 'Stopping Docker infrastructure containers (preserving all persistent volumes)...'
  docker compose --env-file $EnvFile -f (Join-Path $Root 'infrastructure\compose\compose.yaml') stop
} else {
  Write-Host 'Docker infrastructure left running. Pass -IncludeInfra to stop containers without removing volumes.'
}
