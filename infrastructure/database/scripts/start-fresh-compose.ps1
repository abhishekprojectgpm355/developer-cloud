$ErrorActionPreference = "Stop"

$root = (Resolve-Path (Join-Path $PSScriptRoot "../../..")).Path

Set-Location $root

$project = "developer-cloud-fresh"
$container = "developer-cloud-fresh-postgres-1"
$volume = "developer-cloud-fresh_postgres_data"
$envFile = ".env.fresh-compose"

$expectedImage = "postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7"

function Assert-Condition {
    param(
        [bool]$Condition,
        [string]$Message
    )

    if (-not $Condition) {
        throw $Message
    }
}

function Read-EnvironmentFile {
    param([string]$Path)

    $values = @{}

    foreach ($line in Get-Content -LiteralPath $Path) {

        if ([string]::IsNullOrWhiteSpace($line)) {
            continue
        }

        if ($line.TrimStart().StartsWith("#")) {
            continue
        }

        if ($line -notmatch '^([A-Z][A-Z0-9_]*)=(.*)$') {
            throw "Invalid environment file format."
        }

        $key = $Matches[1]
        $value = $Matches[2]

        if ($values.ContainsKey($key)) {
            throw "Duplicate environment key: $key"
        }

        $values[$key] = $value
    }

    return $values
}

Write-Host "STAGE: Environment safety"

Assert-Condition (Test-Path $envFile -PathType Leaf) "Test environment missing."

$git = "C:\Program Files\Git\cmd\git.exe"

& $git check-ignore $envFile

Assert-Condition ($LASTEXITCODE -eq 0) "Test environment is not ignored."

$tracked = & $git ls-files -- $envFile

Assert-Condition ($LASTEXITCODE -eq 0 -and -not $tracked) "Test environment is tracked."

$test = Read-EnvironmentFile $envFile
$main = Read-EnvironmentFile ".env"

$passwordKeys = @(
    "POSTGRES_PASSWORD"
    "POSTGRES_APP_PASSWORD"
    "POSTGRES_MIGRATOR_PASSWORD"
    "VALKEY_PASSWORD"
)

$testSecrets = @()
$mainSecrets = @()

foreach ($key in $passwordKeys) {

    Assert-Condition ($test[$key] -cmatch '^[a-f0-9]{64}$') "Invalid test credential: $key"

    Assert-Condition (-not [string]::IsNullOrWhiteSpace($main[$key])) "Main credential missing: $key"

    $testSecrets += $test[$key]
    $mainSecrets += $main[$key]
}

Assert-Condition (@($testSecrets | Select-Object -Unique).Count -eq 4) "Duplicate test credentials."

foreach ($secret in $testSecrets) {
    Assert-Condition ($mainSecrets -cnotcontains $secret) "Test credential matches main environment."
}

foreach ($key in $test.Keys) {

    $override = [Environment]::GetEnvironmentVariable($key, "Process")

    if ($null -ne $override) {
        throw "Process environment override detected: $key"
    }
}

foreach ($key in @("COMPOSE_FILE", "COMPOSE_PROJECT_NAME", "COMPOSE_ENV_FILES", "COMPOSE_PROFILES")) {

    if ([Environment]::GetEnvironmentVariable($key, "Process")) {
        throw "Unexpected Compose environment override: $key"
    }
}

Assert-Condition ($test["POSTGRES_IMAGE"] -ceq $expectedImage) "Unexpected PostgreSQL image."

Write-Host "PASS: Independent test environment"

Write-Host "STAGE: Resource inventory"

$containers = @(docker ps -a --format '{{.Names}}')

Assert-Condition ($LASTEXITCODE -eq 0) "Container inventory failed."

$volumes = @(docker volume ls --format '{{.Name}}')

Assert-Condition ($LASTEXITCODE -eq 0) "Volume inventory failed."

Assert-Condition ($containers -notcontains $container) "Fresh container already exists."

Assert-Condition ($volumes -notcontains $volume) "Fresh volume already exists."

$projectContainers = @(docker ps -aq --filter "label=com.docker.compose.project=$project")

Assert-Condition ($LASTEXITCODE -eq 0) "Project inventory failed."

Assert-Condition ($projectContainers.Count -eq 0) "Fresh project already contains containers."

Write-Host "PASS: No resource conflicts"

Write-Host "STAGE: Compose configuration"

$composeArgs = @(
    "--env-file", $envFile
    "-p", $project
    "-f", "infrastructure/compose/compose.yaml"
    "-f", "infrastructure/compose/compose.fresh-test.yaml"
)

$raw = docker compose @composeArgs config --format json

Assert-Condition ($LASTEXITCODE -eq 0) "Compose configuration failed."

$config = $raw | Out-String | ConvertFrom-Json
$pg = $config.services.postgres

Assert-Condition ($config.name -ceq $project) "Unexpected project."

Assert-Condition ($pg.image -ceq $expectedImage) "Unexpected image."

Assert-Condition ($pg.network_mode -ceq "none") "Network isolation failed."

Assert-Condition (@($pg.ports | Where-Object { $_ }).Count -eq 0) "Published ports detected."

Assert-Condition ($config.volumes.postgres_data.name -ceq $volume) "Unexpected volume."

Assert-Condition (-not $config.volumes.postgres_data.external) "External volume detected."

Assert-Condition ($pg.environment.POSTGRES_PASSWORD -ceq $test["POSTGRES_PASSWORD"]) "Unexpected bootstrap credential."

Assert-Condition ($pg.environment.POSTGRES_USER -ceq "cloud_bootstrap") "Unexpected bootstrap user."

Assert-Condition ($pg.environment.POSTGRES_DB -ceq "developer_cloud") "Unexpected database."

Assert-Condition ($pg.environment.POSTGRES_INITDB_ARGS -match '--data-checksums') "Checksums not configured."

Assert-Condition ($pg.restart -ceq "no") "Unexpected restart policy."

$dataMounts = @($pg.volumes | Where-Object {
    $_.target -eq "/var/lib/postgresql/data"
})

Assert-Condition ($dataMounts.Count -eq 1) "Unexpected data mount count."

Assert-Condition ($dataMounts[0].type -eq "volume" -and $dataMounts[0].source -eq "postgres_data") "Unexpected data mount."

Remove-Variable raw, config, pg

Write-Host "PASS: Resolved Compose safety checks"

Write-Host "STAGE: Fresh PostgreSQL startup"

docker compose @composeArgs up -d --no-deps --wait --wait-timeout 180 postgres

Assert-Condition ($LASTEXITCODE -eq 0) "Fresh PostgreSQL startup failed."

Write-Host "STAGE: Runtime isolation"

$raw = docker inspect $container

Assert-Condition ($LASTEXITCODE -eq 0) "Container inspection failed."

$meta = @(($raw | Out-String | ConvertFrom-Json))[0]

Assert-Condition ($meta.State.Running) "Container is not running."

Assert-Condition ($meta.State.Health.Status -eq "healthy") "Container is not healthy."

Assert-Condition ($meta.HostConfig.NetworkMode -eq "none") "Runtime network isolation failed."

Assert-Condition ($meta.Config.Labels.'com.docker.compose.project' -eq $project) "Unexpected project label."

Assert-Condition ($meta.Config.Labels.'com.docker.compose.service' -eq "postgres") "Unexpected service label."

Assert-Condition ($meta.Config.Labels.'developer-cloud.purpose' -eq "compose-fresh-test") "Unexpected purpose label."

Assert-Condition ($meta.Config.Image -ceq $expectedImage) "Unexpected runtime image."

$mounts = @($meta.Mounts | Where-Object {
    $_.Destination -eq "/var/lib/postgresql/data"
})

Assert-Condition ($mounts.Count -eq 1) "Unexpected runtime data mount count."

Assert-Condition ($mounts[0].Name -ceq $volume) "Unexpected runtime volume."

$bindings = @($meta.HostConfig.PortBindings.PSObject.Properties | Where-Object {
    $_.Value
})

Assert-Condition ($bindings.Count -eq 0) "Runtime port bindings detected."

Remove-Variable raw, meta

Write-Host "PASS: Runtime isolation"

Write-Host "STAGE: Database verification"

$query = @"
SELECT current_database();
SELECT session_user;
SHOW server_version;
SHOW password_encryption;
SHOW data_checksums;
SHOW hba_file;
SELECT COUNT(*) FROM pg_roles
WHERE rolname IN ('cloud_app', 'cloud_migrator');
SELECT COUNT(*) FROM pg_namespace
WHERE nspname = 'cloud';
"@

$result = $query | docker exec -i $container sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -At -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud'

Assert-Condition ($LASTEXITCODE -eq 0) "Authenticated database verification failed."

$lines = @($result | ForEach-Object { $_.Trim() })

Assert-Condition ($lines.Count -eq 8) "Unexpected database verification output."

Assert-Condition ($lines[0] -eq "developer_cloud") "Unexpected database identity."

Assert-Condition ($lines[1] -eq "cloud_bootstrap") "Unexpected session identity."

Assert-Condition ($lines[2] -match '^17\.12(?:\s|$)') "Unexpected PostgreSQL version."

Assert-Condition ($lines[3] -eq "scram-sha-256") "Unexpected password encryption."

Assert-Condition ($lines[4] -eq "on") "Data checksums are disabled."

Assert-Condition ($lines[5] -eq "/etc/postgresql/pg_hba.conf") "Unexpected HBA configuration."

Assert-Condition ($lines[6] -eq "0") "Restricted roles already exist."

Assert-Condition ($lines[7] -eq "0") "Cloud schema already exists."

[PSCustomObject]@{
    Project = $project
    Container = $container
    Volume = $volume
    PostgreSQL = $lines[2]
    Database = $lines[0]
    Authentication = $lines[3]
    DataChecksums = $lines[4]
    RestrictedRoles = $lines[6]
    CloudSchema = $lines[7]
    Health = "healthy"
} | Format-List

Write-Host "PASS: Authenticated PostgreSQL readiness"
Write-Host "PASS: Data checksums enabled"
Write-Host "PASS: Fresh uninitialized database"
Write-Host "PASS: Fresh Compose deployment"
