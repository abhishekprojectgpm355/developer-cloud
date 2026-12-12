param(
  [switch]$SkipInfra,
  [string]$ProjectName = 'developer-cloud',
  [ValidateSet('runtime-agent', 'build-agent', 'worker', 'api', 'web')]
  [string[]]$Only
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $Root '.env'
. "$PSScriptRoot/local-data.ps1"

if (-not (Test-Path $EnvFile)) {
  throw "Missing .env at $EnvFile. Copy .env.example to .env and configure local secrets first."
}

$DataRoot = Initialize-LocalData $Root
Initialize-HostingFiles $Root $DataRoot
$LogDir = Join-Path $DataRoot 'logs'

if (-not $SkipInfra) {
  Write-Host '[1/3] Starting local Docker infrastructure (preserving persistent volumes)...'
  docker compose -p $ProjectName --env-file $EnvFile -f (Join-Path $Root 'infrastructure\compose\compose.yaml') up -d
  if ($LASTEXITCODE -ne 0) {
    throw 'docker compose up -d failed.'
  }
}

$ExcludedKeys = @(
  'POSTGRES_PASSWORD',
  'POSTGRES_USER',
  'POSTGRES_MIGRATOR_USER',
  'POSTGRES_MIGRATOR_PASSWORD',
  'POSTGRES_IMAGE',
  'VALKEY_IMAGE',
  'CUSTOMER_POSTGRES_BOOTSTRAP_PASSWORD',
  'KEYCLOAK_DB_PASSWORD'
)

function Set-SanitizedEnv {
  Get-Content -LiteralPath $EnvFile | ForEach-Object {
    if ($_ -match '^([A-Za-z0-9_]+)=(.*)$') {
      $k = $matches[1]
      $v = $matches[2]
      if ($k -notin $ExcludedKeys -and $k -ne 'DEVCLOUD_DATA_ROOT') {
        [System.Environment]::SetEnvironmentVariable($k, $v, 'Process')
      }
    }
  }
  [System.Environment]::SetEnvironmentVariable('BUILD_AGENT_URL', 'http://127.0.0.1:4020', 'Process')
}

function Test-PortOpen([int]$Port) {
  try {
    $client = New-Object System.Net.Sockets.TcpClient
    $iar = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
    $ok = $iar.AsyncWaitHandle.WaitOne(400, $false)
    if ($ok) { $client.EndConnect($iar) }
    $client.Close()
    return $ok
  } catch {
    return $false
  }
}

Set-SanitizedEnv

$localDefaults = @{
  STATIC_HOSTING_ROOT = Join-Path $DataRoot 'static-hosting'
  CONTAINER_HOSTING_ROOT = Join-Path $DataRoot 'container-hosting'
  BACKUP_STORAGE_DIR = Join-Path $DataRoot 'db-backups'
  PLATFORM_BACKUP_DIR = Join-Path $DataRoot 'platform-backups'
  MANAGED_GIT_ROOT = Join-Path $DataRoot 'git-repos'
  CONTAINER_RUNTIME_NETWORK = "${ProjectName}_apps_runtime_internal"
}
foreach ($key in $localDefaults.Keys) {
  if ($key -ne 'CONTAINER_RUNTIME_NETWORK' -or ![Environment]::GetEnvironmentVariable($key, 'Process')) {
    [Environment]::SetEnvironmentVariable($key, $localDefaults[$key], 'Process')
  }
}

Write-Host '[2/3] Starting local Developer Cloud Node.js daemons...'

$Daemons = @(
  @{ Name = 'runtime-agent'; Port = 4010; Command = "node `"$Root\apps\runtime-agent\dist\main.js`"" },
  @{ Name = 'build-agent';   Port = 4020; Command = "node `"$Root\apps\build-agent\dist\main.js`"" },
  @{ Name = 'worker';        Port = 0;    Command = "node `"$Root\apps\worker\dist\main.js`"" },
  @{ Name = 'api';           Port = 4000; Command = "node `"$Root\apps\api\dist\main.js`"" },
  @{ Name = 'web';           Port = 3000; Command = "pnpm --filter @cloud/web exec next start -p 3000" }
)

foreach ($d in $Daemons) {
  if ($Only -and $d.Name -notin $Only) { continue }
  if ($d.Port -gt 0 -and (Test-PortOpen $d.Port)) {
    Write-Host "  - $($d.Name) already listening on port $($d.Port); skipping."
    continue
  }
  $outLog = Join-Path $LogDir "local-$($d.Name).out.log"
  $errLog = Join-Path $LogDir "local-$($d.Name).err.log"
  $proc = Start-Process -FilePath 'powershell.exe' `
    -ArgumentList @('-NoProfile', '-Command', $d.Command) `
    -WorkingDirectory $Root `
    -WindowStyle Hidden `
    -RedirectStandardOutput $outLog `
    -RedirectStandardError $errLog `
    -PassThru
  Write-Host "  - Started $($d.Name) (PID $($proc.Id)) -> $outLog"
}

Write-Host '[3/3] Startup triggered. Run .\scripts\local-status.ps1 to verify readiness.'
