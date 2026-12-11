$ErrorActionPreference = "Stop"

$root = (Resolve-Path (Join-Path $PSScriptRoot "../../..")).Path
Set-Location $root

$container = "developer-cloud-postgres-fault-test"
$volume = "developer-cloud_pg_fault_test"

$image = "postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7"

function Assert-Condition {
    param(
        [bool]$Condition,
        [string]$Message
    )

    if (-not $Condition) {
        throw $Message
    }
}

Write-Host "STAGE: Resource capacity"

$memoryInfo = @(docker exec developer-cloud-postgres-1 cat /proc/meminfo)

Assert-Condition ($LASTEXITCODE -eq 0) "Memory inspection failed."

$available = @($memoryInfo | Where-Object {
    $_ -match '^MemAvailable:\s+\d+\s+kB'
})

Assert-Condition ($available.Count -eq 1) "Available memory could not be determined."

$availableKB = [long]([regex]::Match($available[0], '\d+').Value)

Assert-Condition ($availableKB -ge 1048576) "Insufficient available Docker VM memory."

Write-Host "PASS: At least 1 GiB available VM memory"

Write-Host "STAGE: Resource safety"

$containers = @(docker ps -a --format '{{.Names}}')

Assert-Condition ($LASTEXITCODE -eq 0) "Container inventory failed."

$volumes = @(docker volume ls --format '{{.Name}}')

Assert-Condition ($LASTEXITCODE -eq 0) "Volume inventory failed."

Assert-Condition ($containers -notcontains $container) "Fault-test container already exists."

Assert-Condition ($volumes -notcontains $volume) "Fault-test volume already exists."

docker image inspect $image --format '{{.Id}}'

Assert-Condition ($LASTEXITCODE -eq 0) "Pinned image unavailable."

$configDir = (Resolve-Path "infrastructure/database/config").Path

$postgresConfig = Join-Path $configDir "postgresql.conf"
$hbaConfig = Join-Path $configDir "pg_hba.conf"

Assert-Condition (Test-Path $postgresConfig -PathType Leaf) "PostgreSQL configuration missing."

Assert-Condition (Test-Path $hbaConfig -PathType Leaf) "HBA configuration missing."

Write-Host "PASS: Resource safety"

Write-Host "STAGE: Independent bootstrap credential"

$bytes = New-Object byte[] 32

$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()

try {
    $rng.GetBytes($bytes)

    $password = [BitConverter]::ToString($bytes).Replace("-", "").ToLowerInvariant()
}
finally {
    $rng.Dispose()
    [Array]::Clear($bytes, 0, $bytes.Length)
}

Assert-Condition ($password -cmatch '^[a-f0-9]{64}$') "Credential generation failed."

Write-Host "PASS: Secure bootstrap credential generated"

Write-Host "STAGE: Dedicated volume creation"

docker volume create --label "developer-cloud.purpose=fault-test" $volume

Assert-Condition ($LASTEXITCODE -eq 0) "Volume creation failed."

Write-Host "PASS: Dedicated fault-test volume"

Write-Host "STAGE: Fault-test container startup"

$previousPassword = [Environment]::GetEnvironmentVariable("POSTGRES_PASSWORD", "Process")

try {
    [Environment]::SetEnvironmentVariable(
        "POSTGRES_PASSWORD",
        $password,
        "Process"
    )

    $runArgs = @(
        "run"
        "-d"
        "--name", $container
        "--label", "developer-cloud.purpose=fault-test"
        "--network", "none"
        "--restart", "no"
        "--memory", "512m"
        "--cpus", "0.5"
        "--shm-size", "128m"
        "--stop-timeout", "60"
        "--security-opt", "no-new-privileges:true"
        "--env", "POSTGRES_USER=cloud_bootstrap"
        "--env", "POSTGRES_DB=developer_cloud"
        "--env", "POSTGRES_PASSWORD"
        "--env", "POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 --auth-local=scram-sha-256 --data-checksums"
        "--mount", "type=volume,source=$volume,target=/var/lib/postgresql/data"
        "--mount", "type=bind,source=$postgresConfig,target=/etc/postgresql/postgresql.conf,readonly"
        "--mount", "type=bind,source=$hbaConfig,target=/etc/postgresql/pg_hba.conf,readonly"
        $image
        "postgres"
        "-c", "config_file=/etc/postgresql/postgresql.conf"
    )

    docker @runArgs

    Assert-Condition ($LASTEXITCODE -eq 0) "Fault-test container startup failed."
}
finally {
    [Environment]::SetEnvironmentVariable(
        "POSTGRES_PASSWORD",
        $previousPassword,
        "Process"
    )

    Remove-Variable password, previousPassword
}

Write-Host "PASS: Fault-test container created"

Write-Host "STAGE: Authenticated readiness"

$ready = $false

for ($i = 0; $i -lt 90; $i++) {

    $previousPreference = $ErrorActionPreference

    try {
        $ErrorActionPreference = "Continue"

        $result = docker exec $container sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -Atqc "SELECT 1" -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud' 2>&1

        $exitCode = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previousPreference
    }

    if ($exitCode -eq 0 -and ($result | Out-String).Trim() -eq "1") {
        $ready = $true
        break
    }

    Start-Sleep -Seconds 2
}

Assert-Condition $ready "Authenticated readiness timeout."

Write-Host "PASS: Authenticated PostgreSQL readiness"

Write-Host "STAGE: Runtime isolation"

$raw = docker inspect $container

Assert-Condition ($LASTEXITCODE -eq 0) "Container inspection failed."

$meta = @(($raw | Out-String | ConvertFrom-Json))[0]

Assert-Condition ($meta.State.Running) "Container not running."

Assert-Condition ($meta.Config.Labels.'developer-cloud.purpose' -eq "fault-test") "Unexpected purpose label."

Assert-Condition ($meta.HostConfig.NetworkMode -eq "none") "Network isolation failed."

Assert-Condition ($meta.Config.Image -ceq $image) "Unexpected image."

Assert-Condition ($meta.HostConfig.Memory -eq 536870912) "Unexpected memory limit."

Assert-Condition ($meta.HostConfig.NanoCpus -eq 500000000) "Unexpected CPU limit."

Assert-Condition ($meta.HostConfig.RestartPolicy.Name -eq "no") "Unexpected restart policy."

$mounts = @($meta.Mounts | Where-Object {
    $_.Destination -eq "/var/lib/postgresql/data"
})

Assert-Condition ($mounts.Count -eq 1) "Unexpected data mount count."

Assert-Condition ($mounts[0].Type -eq "volume" -and $mounts[0].Name -eq $volume) "Unexpected data volume."

$bindings = @($meta.HostConfig.PortBindings.PSObject.Properties | Where-Object {
    $_.Value
})

Assert-Condition ($bindings.Count -eq 0) "Unexpected published ports."

Remove-Variable raw, meta

Write-Host "PASS: Runtime isolation and resource limits"

Write-Host "STAGE: Fresh database verification"

$query = @'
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
'@

$result = "SELECT 1;" | docker exec -i $container sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -At -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud' 2>&1

Assert-Condition ($LASTEXITCODE -eq 0) "Database verification failed."

Assert-Condition ($result.Count -eq 8) "Unexpected database verification output."

Assert-Condition ($result[0] -eq "developer_cloud") "Unexpected database."

Assert-Condition ($result[1] -eq "cloud_bootstrap") "Unexpected bootstrap identity."

Assert-Condition ($result[2] -match '^17\.12(?:\s|$)') "Unexpected PostgreSQL version."

Assert-Condition ($result[3] -eq "scram-sha-256") "Unexpected authentication."

Assert-Condition ($result[4] -eq "on") "Data checksums disabled."

Assert-Condition ($result[5] -eq "/etc/postgresql/pg_hba.conf") "Unexpected HBA path."

Assert-Condition ($result[6] -eq "0") "Restricted roles already exist."

Assert-Condition ($result[7] -eq "0") "Cloud schema already exists."

[PSCustomObject]@{
    Container = $container
    Volume = $volume
    PostgreSQL = $result[2]
    Database = $result[0]
    Authentication = $result[3]
    DataChecksums = $result[4]
    RestrictedRoles = $result[6]
    CloudSchema = $result[7]
    MemoryLimit = "512 MiB"
    CPULimit = "0.5"
    Network = "none"
} | Format-List

Write-Host "PASS: Fresh uninitialized fault-test database"
Write-Host "PASS: Fault-test environment deployment"