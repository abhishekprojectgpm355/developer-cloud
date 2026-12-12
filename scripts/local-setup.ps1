param([ValidatePattern('^[a-z0-9][a-z0-9_-]*$')][string]$ProjectName = 'developer-cloud')

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env'
$compose = @('compose', '-p', $ProjectName, '--env-file', $envFile, '-f', (Join-Path $root 'infrastructure/compose/compose.yaml'))

function Assert-Succeeded([string]$step) {
  if ($LASTEXITCODE -ne 0) { throw "$step failed (exit $LASTEXITCODE)." }
}

function Invoke-DatabaseSql([string]$service, [string]$database, [string]$role, [string]$sql) {
  $shell = 'PGPASSWORD="$POSTGRES_PASSWORD" exec psql -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$1" -d "$2"'
  $sql | docker @compose exec -T $service sh -c $shell -- $role $database 2>$null | Out-Null
  Assert-Succeeded "Local $service initialization"
}

Push-Location $root
try {
  if (!(Test-Path -LiteralPath $envFile)) {
    $secretKeys = @('POSTGRES_PASSWORD','POSTGRES_APP_PASSWORD','POSTGRES_MIGRATOR_PASSWORD','VALKEY_PASSWORD',
      'BETTER_AUTH_SECRET','SEAWEEDFS_S3_ACCESS_KEY','SEAWEEDFS_S3_SECRET_KEY','CUSTOMER_POSTGRES_BOOTSTRAP_PASSWORD',
      'CUSTOMER_POSTGRES_PROVISIONER_PASSWORD','KEYCLOAK_ADMIN_PASSWORD','KEYCLOAK_DB_PASSWORD','RUNTIME_AGENT_TOKEN',
      'BUILD_AGENT_TOKEN','CUSTOMER_CREDENTIAL_ENCRYPTION_KEY','AUTH_CLIENT_SECRET_ENCRYPTION_KEY',
      'CONTAINER_ENV_ENCRYPTION_KEY','SECRETS_MANAGER_ENCRYPTION_KEY','STORAGE_PRESIGN_SECRET')
    Get-Content '.env.example' | ForEach-Object {
      if ($_ -match '^([A-Z0-9_]+)=$' -and $Matches[1] -in $secretKeys) {
        $bytes = New-Object byte[] 32
        $random = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $random.GetBytes($bytes) } finally { $random.Dispose() }
        $Matches[1] + '=' + ([BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant())
      } else { $_ }
    } | Set-Content -LiteralPath $envFile -Encoding ascii
  }

  $settings = @{}
  Get-Content -LiteralPath $envFile | ForEach-Object {
    if ($_ -match '^([A-Z0-9_]+)=(.*)$') { $settings[$Matches[1]] = $Matches[2] }
  }
  if ($settings.NODE_ENV -ne 'development' -or $settings.PLATFORM_RELEASE_MODE -eq 'production' -or
      $settings.POSTGRES_HOST -notin @('127.0.0.1','localhost') -or $settings.POSTGRES_PORT -ne '5432' -or
      $settings.POSTGRES_DB -ne 'developer_cloud' -or $settings.POSTGRES_MIGRATOR_USER -ne 'cloud_migrator' -or
      $settings.POSTGRES_APP_USER -ne 'cloud_app' -or $settings.CUSTOMER_POSTGRES_PROVISIONER_USER -ne 'cust_provisioner') {
    throw 'Local setup requires the platform database and roles from .env.example.'
  }
  foreach ($key in 'POSTGRES_APP_PASSWORD','POSTGRES_MIGRATOR_PASSWORD','CUSTOMER_POSTGRES_PROVISIONER_PASSWORD') {
    if ($settings[$key] -notmatch '^[A-Za-z0-9_+./=@-]{32,}$') { throw "Invalid local password format for $key." }
  }

  $directories = @('.data/static-hosting/published','.data/static-hosting/caddy-config/sites',
    '.data/static-hosting/dns','.data/container-hosting/traefik-dynamic')
  New-Item -ItemType Directory -Path $directories -Force | Out-Null
  if (!(Test-Path '.data/static-hosting/dns/db.devcloud.test')) {
    Copy-Item 'infrastructure/static-hosting/db.devcloud.test' '.data/static-hosting/dns/db.devcloud.test'
  }
  if (!(Test-Path '.data/static-hosting/caddy-config/reload.seq')) {
    Set-Content '.data/static-hosting/caddy-config/reload.seq' '0' -Encoding ascii
  }

  pnpm install --frozen-lockfile
  Assert-Succeeded 'Dependency install'
  docker @compose up -d --wait --wait-timeout 240
  Assert-Succeeded 'Docker infrastructure startup'

  $bootstrap = @(
    "\set expected_state 'ANY'"
    "\set app_password '$($settings.POSTGRES_APP_PASSWORD)'"
    "\set migrator_password '$($settings.POSTGRES_MIGRATOR_PASSWORD)'"
    (Get-Content 'infrastructure/database/scripts/initialize-database.sql' -Raw)
  ) -join "`n"
  Invoke-DatabaseSql 'postgres' 'developer_cloud' 'cloud_bootstrap' $bootstrap

  $customerSql = @"
SELECT 'CREATE ROLE cust_provisioner LOGIN CREATEDB CREATEROLE PASSWORD ' || quote_literal('$($settings.CUSTOMER_POSTGRES_PROVISIONER_PASSWORD)')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cust_provisioner') \gexec
"@
  Invoke-DatabaseSql 'customer-postgres' 'customer_admin' 'cust_bootstrap' $customerSql

  $previousMigrationUrl = $env:PRISMA_MIGRATION_DATABASE_URL
  $password = [uri]::EscapeDataString($settings.POSTGRES_MIGRATOR_PASSWORD)
  try {
    $env:PRISMA_MIGRATION_DATABASE_URL = "postgresql://cloud_migrator:${password}@127.0.0.1:5432/developer_cloud?schema=cloud"
    pnpm --filter @cloud/database-migrations exec prisma migrate deploy --config prisma.config.ts
    Assert-Succeeded 'Database migrations'
  } finally {
    [Environment]::SetEnvironmentVariable('PRISMA_MIGRATION_DATABASE_URL', $previousMigrationUrl, 'Process')
  }

  pnpm build
  Assert-Succeeded 'Project build'
  & "$PSScriptRoot/local-start.ps1" -SkipInfra -ProjectName $ProjectName
  $deadline = [DateTime]::UtcNow.AddSeconds(90)
  do {
    try {
      $api = Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:4000/api/v1/health/ready' -TimeoutSec 3
      $web = Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3000/login' -TimeoutSec 3
      if ($api.StatusCode -eq 200 -and $web.StatusCode -eq 200) {
        Write-Host 'Ready: http://127.0.0.1:3000/login'
        return
      }
    } catch {
      Start-Sleep -Seconds 2
    }
  } while ([DateTime]::UtcNow -lt $deadline)
  throw 'Local API or web readiness timed out. Check logs/local-*.err.log.'
} finally {
  Pop-Location
}
