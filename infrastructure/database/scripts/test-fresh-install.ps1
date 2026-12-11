$ErrorActionPreference = "Stop"

$root = (Resolve-Path (
    Join-Path $PSScriptRoot "../../.."
)).Path

$container = "developer-cloud-postgres-fresh-test"
$volume = "developer-cloud_pg_fresh_test"

$envFile = Join-Path $root ".env"

$configDir = Join-Path `
    $root "infrastructure/database/config"

$postgresConfig = Join-Path `
    $configDir "postgresql.conf"

$hbaConfig = Join-Path `
    $configDir "pg_hba.conf"

function New-SecurePassword {

    $bytes = New-Object byte[] 32

    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()

    try {
        $rng.GetBytes($bytes)

        return (
            [BitConverter]::ToString($bytes)
        ).Replace("-", "").ToLowerInvariant()
    }
    finally {
        $rng.Dispose()
    }
}

# Validate required files.

foreach ($file in @(
    $envFile,
    $postgresConfig,
    $hbaConfig
)) {
    if (-not (Test-Path $file -PathType Leaf)) {
        throw "Required file missing: $file"
    }
}

# Read only the pinned image reference.

$imageEntries = @(
    Get-Content $envFile |
        Where-Object { $_ -match '^POSTGRES_IMAGE=' }
)

if ($imageEntries.Count -ne 1) {
    throw "Invalid PostgreSQL image configuration."
}

$image = $imageEntries[0].Substring(
    "POSTGRES_IMAGE=".Length
)

if ($image -notmatch '@sha256:[a-f0-9]{64}$') {
    throw "PostgreSQL image must be digest-pinned."
}

# Ensure Docker is available.

docker info --format '{{.ServerVersion}}'

if ($LASTEXITCODE -ne 0) {
    throw "Docker engine unavailable."
}

# Refuse to reuse existing test resources.

$containers = @(
    docker ps -a --format '{{.Names}}'
)

if ($LASTEXITCODE -ne 0) {
    throw "Container inspection failed."
}

if ($containers -contains $container) {
    throw "Fresh test container already exists."
}

$volumes = @(
    docker volume ls --format '{{.Name}}'
)

if ($LASTEXITCODE -ne 0) {
    throw "Volume inspection failed."
}

if ($volumes -contains $volume) {
    throw "Fresh test volume already exists."
}

# Create isolated volume.

docker volume create `
    --label developer-cloud.purpose=fresh-test `
    $volume

if ($LASTEXITCODE -ne 0) {
    throw "Test volume creation failed."
}

# Generate temporary bootstrap credential.

$previousPassword = [Environment]::GetEnvironmentVariable(
    "POSTGRES_PASSWORD", "Process"
)

try {
    $env:POSTGRES_PASSWORD = New-SecurePassword

    $dockerArgs = @(
        "run"
        "-d"
        "--name", $container
        "--label", "developer-cloud.purpose=fresh-test"
        "--network", "none"
        "--memory", "1g"
        "--cpus", "1"
        "--shm-size", "128m"
        "--security-opt", "no-new-privileges:true"
        "--env", "POSTGRES_PASSWORD"
        "--env", "POSTGRES_USER=cloud_bootstrap"
        "--env", "POSTGRES_DB=developer_cloud"
        "--env", "POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 --auth-local=scram-sha-256"
        "--mount", "type=volume,source=$volume,target=/var/lib/postgresql/data"
        "--mount", "type=bind,source=$postgresConfig,target=/etc/postgresql/postgresql.conf,readonly"
        "--mount", "type=bind,source=$hbaConfig,target=/etc/postgresql/pg_hba.conf,readonly"
        $image
        "postgres"
        "-c"
        "config_file=/etc/postgresql/postgresql.conf"
    )

    docker @dockerArgs

    if ($LASTEXITCODE -ne 0) {
        throw "Fresh PostgreSQL startup failed."
    }
}
finally {
    [Environment]::SetEnvironmentVariable(
        "POSTGRES_PASSWORD",
        $previousPassword,
        "Process"
    )

    Remove-Variable previousPassword `
        -ErrorAction SilentlyContinue
}

# Wait for the final PostgreSQL server.

$ready = $false

for ($attempt = 1; $attempt -le 60; $attempt++) {

    docker exec $container `
        pg_isready `
        -h 127.0.0.1 `
        -U cloud_bootstrap `
        -d developer_cloud |
        Out-Null

    if ($LASTEXITCODE -eq 0) {
        $ready = $true
        break
    }

    Start-Sleep -Seconds 2
}

if (-not $ready) {
    throw "Fresh PostgreSQL readiness timeout."
}

# Verify authenticated database connection.

@"
SELECT version();
SELECT current_database(), current_user;
SHOW password_encryption;
SHOW hba_file;
"@ |
    docker exec -i $container sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud'

if ($LASTEXITCODE -ne 0) {
    throw "Fresh database authentication failed."
}

Write-Host ""
Write-Host "PASS: Fresh PostgreSQL installation" `
    -ForegroundColor Green

Write-Host "Test container: $container"
Write-Host "Test volume: $volume"
Write-Host "Existing database preserved."
