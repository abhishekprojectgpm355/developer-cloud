<#
.SYNOPSIS
  Isolated PostgreSQL 17.12 Trixie candidate test harness helpers (R2-C3 / R2-C4 / R2-C14).
  Preserves Main target validation untouched.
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
  } finally {
    $ErrorActionPreference = $prev
  }
  if ($AllowedExitCodes -notcontains $code) {
    throw "Native command '$Exe $($CmdArgs -join ' ')' failed with exit code $code. Output: $($out -join "`n")"
  }
  return [pscustomobject]@{ ExitCode = $code; Output = ($out -join "`n") }
}

function Test-OwnershipRecord {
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
    throw "FAIL-CLOSED: Main resource cannot be owned by Trixie test manifest!"
  }
  if ($ActualContainerName -ne $Manifest.ContainerName -or
      $ActualImageId -ne $Manifest.ExpectedImageId -or
      $ActualRunId -ne $Manifest.RunId -or
      $ActualPurpose -ne 'pg17-trixie-validation' -or
      $ActualVolumeName -ne $Manifest.VolumeName -or
      $ActualNetworkName -ne $Manifest.NetworkName) {
    throw "FAIL-CLOSED: Ownership mismatch detected!"
  }
  return $true
}

function New-TrixieApiProcessEnvironment {
  param(
    [Parameter(Mandatory)][string]$AppPassword,
    [string]$PostgresHost = '127.0.0.1',
    [string]$PostgresPort = '55432',
    [string]$PostgresDb = 'developer_cloud',
    [string]$PostgresSchema = 'cloud',
    [string]$AppUser = 'cloud_app',
    [string]$ApiPort = '4409'
  )
  if ($PostgresHost -ne '127.0.0.1' -or $PostgresPort -ne '55432') {
    throw "FAIL-CLOSED: Refusing non-candidate target ${PostgresHost}:${PostgresPort} (Main 5432 and retired 55433 prohibited)."
  }
  if ($PostgresDb -ne 'developer_cloud' -or $PostgresSchema -ne 'cloud' -or $AppUser -ne 'cloud_app') {
    throw "FAIL-CLOSED: Invalid runtime database/schema/user."
  }
  if ([string]::IsNullOrWhiteSpace($AppPassword) -or $AppPassword.Length -lt 16) {
    throw "FAIL-CLOSED: Invalid candidate runtime password."
  }
  $envOut = @{}
  foreach ($entry in [System.Environment]::GetEnvironmentVariables().GetEnumerator()) {
    $envOut[[string]$entry.Key] = [string]$entry.Value
  }
  foreach ($prohibited in @('DATABASE_URL', 'DIRECT_URL', 'PRISMA_MIGRATION_DATABASE_URL', 'POSTGRES_PASSWORD', 'POSTGRES_MIGRATOR_PASSWORD', 'POSTGRES_USER')) {
    $envOut.Remove($prohibited)
  }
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

function Start-TrixieApiProcess {
  param(
    [Parameter(Mandatory)][hashtable]$ChildEnv,
    [Parameter(Mandatory)][string]$EntrypointPath
  )
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = 'node'
  $psi.Arguments = "`"$EntrypointPath`""
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.EnvironmentVariables.Clear()
  foreach ($kv in $ChildEnv.GetEnumerator()) {
    $psi.EnvironmentVariables[$kv.Key] = $kv.Value
  }
  $proc = [System.Diagnostics.Process]::Start($psi)
  if (-not $proc) { throw "Failed to start API child process." }
  return $proc
}
