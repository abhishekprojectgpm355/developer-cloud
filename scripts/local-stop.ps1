param(
  [switch]$IncludeInfra,
  [string]$ProjectName = 'developer-cloud'
)

$ErrorActionPreference = 'Continue'
$Root = Split-Path -Parent $PSScriptRoot

Write-Host 'Stopping local Developer Cloud Node.js daemons...'
$Patterns = @(
  "$Root\apps\api\dist\main.js",
  "$Root\apps\worker\dist\main.js",
  "$Root\apps\runtime-agent\dist\main.js",
  "$Root\apps\build-agent\dist\main.js",
  "$Root\apps\web\node_modules\"
)

$procs = Get-CimInstance Win32_Process | Where-Object {
  $cmd = $_.CommandLine
  $cmd -and ($Patterns | Where-Object { $cmd.IndexOf($_, [StringComparison]::OrdinalIgnoreCase) -ge 0 })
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
  docker compose -p $ProjectName --env-file $EnvFile -f (Join-Path $Root 'infrastructure\compose\compose.yaml') stop
} else {
  Write-Host 'Docker infrastructure left running. Pass -IncludeInfra to stop containers without removing volumes.'
}
