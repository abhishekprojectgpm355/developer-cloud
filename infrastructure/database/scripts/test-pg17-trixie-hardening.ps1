<#
.SYNOPSIS
  R3 Isolated Hardened PostgreSQL 17.12 Trixie validation harness (R3-D / R3-E / R3-N).
#>
$ErrorActionPreference = 'Stop'

function New-RandomHex([int]$Bytes = 24) {
  $buf = New-Object byte[] $Bytes
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($buf) } finally { $rng.Dispose() }
  return ([BitConverter]::ToString($buf)).Replace('-', '').ToLowerInvariant()
}

function Invoke-CheckedNative([string]$Exe, [string[]]$CmdArgs, [int[]]$AllowedExitCodes = @(0)) {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $out = & $Exe @CmdArgs 2>&1 | ForEach-Object { $_.ToString() }
    $code = $LASTEXITCODE
  } finally { $ErrorActionPreference = $prev }
  if ($AllowedExitCodes -notcontains $code) {
    throw "Native command '$Exe' failed with exit code $code. Output: $($out -join "`n")"
  }
  return [pscustomobject]@{ ExitCode = $code; Output = ($out -join "`n") }
}

function Assert-HardenedComposeConfig {
  param([Parameter(Mandatory)]$ComposeObj)

  if ($ComposeObj.name -ne 'developer-cloud-pg17-trixie-hardened-test') { throw "Unexpected project name: $($ComposeObj.name)" }
  $svcNames = @($ComposeObj.services.PSObject.Properties.Name)
  if ($svcNames.Count -ne 1 -or $svcNames[0] -ne 'postgres') { throw "Expected single 'postgres' service" }
  $pg = $ComposeObj.services.postgres

  $expectedImg = 'postgres:17.12-trixie@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9'
  if ($pg.image -ne $expectedImg) { throw "Unexpected image: $($pg.image)" }
  if ($pg.pull_policy -ne 'never') { throw "pull_policy must be never" }
  if ($pg.container_name -ne 'developer-cloud-pg17-trixie-hardened-test-postgres-1') { throw "Unexpected container_name" }
  if ($pg.restart -ne 'no') { throw "restart must be no" }
  if ($pg.privileged -eq $true) { throw "privileged mode prohibited" }
  if ($pg.network_mode -or $pg.pid -or $pg.ipc) { throw "Host namespaces prohibited" }
  if ($pg.devices -and @($pg.devices).Count -gt 0) { throw "Device mappings prohibited" }

  $capDrop = @($pg.cap_drop)
  if ($capDrop -notcontains 'ALL') { throw "cap_drop must contain ALL" }
  $capAdd = @($pg.cap_add | Sort-Object)
  $expectedAdd = @('CHOWN', 'DAC_OVERRIDE', 'FOWNER', 'SETGID', 'SETUID')
  if (($capAdd -join ',') -ne ($expectedAdd -join ',')) { throw "Unexpected cap_add: $($capAdd -join ',')" }

  if ($pg.read_only -ne $true) { throw "read_only must be true" }
  $tmpfs = @($pg.tmpfs | Sort-Object)
  if ($tmpfs.Count -ne 2 -or $tmpfs[0] -notmatch '^/tmp:' -or $tmpfs[1] -notmatch '^/var/run/postgresql:') {
    throw "Unexpected tmpfs config"
  }
  if ($pg.pids_limit -ne 100) { throw "pids_limit must be 100" }
  if ([int64]$pg.mem_limit -ne 1073741824) { throw "mem_limit must be 1 GiB" }
  if ([double]$pg.cpus -ne 1.0) { throw "cpus must be 1.0" }
  if ([int64]$pg.shm_size -ne 134217728) { throw "shm_size must be 128 MiB" }
  if (@($pg.security_opt) -notcontains 'no-new-privileges:true') { throw "no-new-privileges:true required" }
  if (-not $pg.healthcheck -or -not $pg.logging -or $pg.logging.driver -ne 'json-file') { throw "healthcheck/logging missing" }

  $ports = @($pg.ports)
  if ($ports.Count -ne 1 -or $ports[0].host_ip -ne '127.0.0.1' -or [int]$ports[0].published -ne 55432 -or [int]$ports[0].target -ne 5432) {
    throw "Port must be loopback-only 127.0.0.1:55432:5432"
  }
  foreach ($vol in @($pg.volumes)) {
    $src = [string]$vol.source
    if ($src -match 'docker\.sock' -or $src -eq 'developer-cloud_postgres_data') { throw "Prohibited volume mount: $src" }
    if ($vol.target -ne '/var/lib/postgresql/data' -and $vol.read_only -ne $true) { throw "Config mount must be read-only: $($vol.target)" }
  }
  if ($ComposeObj.networks.PSObject.Properties.Name -contains 'cloud_internal') { throw "Main network reference prohibited" }
  return $true
}

function Test-HardenedOwnershipRecord {
  param(
    [Parameter(Mandatory)]$Manifest,
    [Parameter(Mandatory)][string]$ActualContainerName,
    [Parameter(Mandatory)][string]$ActualImageId,
    [Parameter(Mandatory)][string]$ActualRunId,
    [Parameter(Mandatory)][string]$ActualPurpose,
    [Parameter(Mandatory)][string]$ActualVolumeName,
    [Parameter(Mandatory)][string]$ActualNetworkName
  )
  if ($ActualContainerName -eq 'developer-cloud-postgres-1' -or
      $ActualVolumeName -eq 'developer-cloud_postgres_data' -or
      $ActualNetworkName -eq 'developer-cloud_cloud_internal') {
    throw "FAIL-CLOSED: Main resource prohibited!"
  }
  if ($ActualContainerName -ne $Manifest.ContainerName -or
      $ActualImageId -ne $Manifest.ExpectedImageId -or
      $ActualRunId -ne $Manifest.RunId -or
      $ActualPurpose -ne 'pg17-trixie-hardening-validation' -or
      $ActualVolumeName -ne $Manifest.VolumeName -or
      $ActualNetworkName -ne $Manifest.NetworkName) {
    throw "FAIL-CLOSED: Ownership mismatch!"
  }
  return $true
}

function New-HardenedApiProcessEnvironment {
  param(
    [Parameter(Mandatory)][string]$AppPassword,
    [string]$PostgresHost = '127.0.0.1',
    [string]$PostgresPort = '55432',
    [string]$PostgresDb = 'developer_cloud',
    [string]$PostgresSchema = 'cloud',
    [string]$AppUser = 'cloud_app',
    [string]$ApiPort = '4409'
  )
  if ($PostgresHost -ne '127.0.0.1' -or $PostgresPort -ne '55432') { throw "FAIL-CLOSED: Refusing non-candidate target ${PostgresHost}:${PostgresPort}" }
  if ($PostgresDb -ne 'developer_cloud' -or $PostgresSchema -ne 'cloud' -or $AppUser -ne 'cloud_app') { throw "FAIL-CLOSED: Invalid runtime DB/schema/user" }
  if ([string]::IsNullOrWhiteSpace($AppPassword) -or $AppPassword.Length -lt 16) { throw "FAIL-CLOSED: Invalid password" }
  $envOut = @{}
  foreach ($entry in [System.Environment]::GetEnvironmentVariables().GetEnumerator()) { $envOut[[string]$entry.Key] = [string]$entry.Value }
  foreach ($p in @('DATABASE_URL','DIRECT_URL','PRISMA_MIGRATION_DATABASE_URL','POSTGRES_PASSWORD','POSTGRES_MIGRATOR_PASSWORD','POSTGRES_USER')) { $envOut.Remove($p) }
  $envOut['NODE_ENV'] = 'development'
  $envOut['API_PORT'] = $ApiPort
  $envOut['POSTGRES_HOST'] = $PostgresHost
  $envOut['POSTGRES_PORT'] = $PostgresPort
  $envOut['POSTGRES_DB'] = $PostgresDb
  $envOut['POSTGRES_SCHEMA'] = $PostgresSchema
  $envOut['POSTGRES_APP_USER'] = $AppUser
  $envOut['POSTGRES_APP_PASSWORD'] = $AppPassword
  return $envOut
}

function Start-HardenedApiProcess {
  param([Parameter(Mandatory)][hashtable]$ChildEnv, [Parameter(Mandatory)][string]$EntrypointPath)
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = 'node'
  $psi.Arguments = "`"$EntrypointPath`""
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.EnvironmentVariables.Clear()
  foreach ($kv in $ChildEnv.GetEnumerator()) { $psi.EnvironmentVariables[$kv.Key] = $kv.Value }
  $proc = [System.Diagnostics.Process]::Start($psi)
  if (-not $proc) { throw "Failed to start API process" }
  return $proc
}
