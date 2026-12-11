$ErrorActionPreference = "Stop"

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

Write-Host "STAGE: Container safety"

$raw = docker inspect $container

Assert-Condition ($LASTEXITCODE -eq 0) "Container inspection failed."

$meta = @(($raw | Out-String | ConvertFrom-Json))[0]

Assert-Condition ($meta.State.Running) "Container not running."

Assert-Condition (-not $meta.State.OOMKilled) "Container OOM detected."

Assert-Condition ($meta.RestartCount -eq 0) "Unexpected restart count."

Assert-Condition ($meta.Config.Labels.'developer-cloud.purpose' -eq "fault-test") "Unexpected purpose label."

Assert-Condition ($meta.Config.Image -ceq $image) "Unexpected image."

Assert-Condition ($meta.HostConfig.NetworkMode -eq "none") "Unexpected network."

Assert-Condition ($meta.HostConfig.Memory -eq 536870912) "Unexpected memory limit."

Assert-Condition ($meta.HostConfig.NanoCpus -eq 500000000) "Unexpected CPU limit."

Assert-Condition ($meta.HostConfig.ShmSize -eq 134217728) "Unexpected shared memory."

Assert-Condition ($meta.HostConfig.RestartPolicy.Name -eq "no") "Unexpected restart policy."

Assert-Condition ($meta.HostConfig.SecurityOpt -contains "no-new-privileges:true") "Security option missing."

$bindings = @($meta.HostConfig.PortBindings.PSObject.Properties | Where-Object {
    $_.Value
})

Assert-Condition ($bindings.Count -eq 0) "Published ports detected."

Write-Host "PASS: Runtime isolation"
Write-Host "PASS: Resource limits"
Write-Host "PASS: Container security options"

Write-Host "STAGE: Storage isolation"

$dataMounts = @($meta.Mounts | Where-Object {
    $_.Destination -eq "/var/lib/postgresql/data"
})

Assert-Condition ($dataMounts.Count -eq 1) "Unexpected data mount count."

Assert-Condition ($dataMounts[0].Type -eq "volume") "Unexpected data mount type."

Assert-Condition ($dataMounts[0].Name -ceq $volume) "Unexpected data volume."

Assert-Condition ($dataMounts[0].RW) "Data volume not writable."

foreach ($destination in @(
    "/etc/postgresql/postgresql.conf",
    "/etc/postgresql/pg_hba.conf"
)) {
    $mount = @($meta.Mounts | Where-Object {
        $_.Destination -eq $destination
    })

    Assert-Condition ($mount.Count -eq 1) "Configuration mount missing."

    Assert-Condition ($mount[0].Type -eq "bind") "Unexpected configuration mount type."

    Assert-Condition (-not $mount[0].RW) "Configuration mount writable."
}

Remove-Variable raw, meta

$attached = @(docker ps -a --filter "volume=$volume" --format '{{.Names}}')

Assert-Condition ($LASTEXITCODE -eq 0) "Volume attachment inspection failed."

Assert-Condition ($attached.Count -eq 1) "Unexpected volume attachments."

Assert-Condition ($attached[0] -ceq $container) "Unexpected volume owner."

Write-Host "PASS: Dedicated data volume"
Write-Host "PASS: Read-only configuration mounts"

Write-Host "STAGE: Authenticated readiness"

$result = "SELECT 1;" | docker exec -i $container sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -At -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud'

Assert-Condition ($LASTEXITCODE -eq 0) "Authenticated connection failed."

Assert-Condition (($result | Out-String).Trim() -eq "1") "Unexpected readiness result."

Write-Host "PASS: Authenticated readiness"

Write-Host "STAGE: Database verification"

$query = @'
SELECT current_database();
SELECT session_user;
SHOW server_version;
SHOW password_encryption;
SHOW data_checksums;
SHOW hba_file;
SHOW fsync;
SHOW synchronous_commit;
SHOW full_page_writes;
SELECT COUNT(*) FROM pg_roles
WHERE rolname IN ('cloud_app', 'cloud_migrator');
SELECT COUNT(*) FROM pg_namespace
WHERE nspname = 'cloud';
'@

$result = @($query | docker exec -i $container sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -At -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud')

Assert-Condition ($LASTEXITCODE -eq 0) "Database verification failed."

Assert-Condition ($result.Count -eq 11) "Unexpected verification output."

Assert-Condition ($result[0] -eq "developer_cloud") "Unexpected database."

Assert-Condition ($result[1] -eq "cloud_bootstrap") "Unexpected bootstrap role."

Assert-Condition ($result[2] -match '^17\.12(?:\s|$)') "Unexpected version."

Assert-Condition ($result[3] -eq "scram-sha-256") "Unexpected password encryption."

Assert-Condition ($result[4] -eq "on") "Data checksums disabled."

Assert-Condition ($result[5] -eq "/etc/postgresql/pg_hba.conf") "Unexpected HBA configuration."

Assert-Condition ($result[6] -eq "on") "fsync disabled."

Assert-Condition ($result[7] -eq "on") "Synchronous commit disabled."

Assert-Condition ($result[8] -eq "on") "Full page writes disabled."

Assert-Condition ($result[9] -eq "0") "Restricted roles already exist."

Assert-Condition ($result[10] -eq "0") "Cloud schema already exists."

[PSCustomObject]@{
    Container = $container
    Volume = $volume
    PostgreSQL = $result[2]
    Database = $result[0]
    Authentication = $result[3]
    DataChecksums = $result[4]
    Fsync = $result[6]
    SynchronousCommit = $result[7]
    FullPageWrites = $result[8]
    RestrictedRoles = $result[9]
    CloudSchema = $result[10]
} | Format-List

Write-Host "PASS: Data checksums enabled"
Write-Host "PASS: Durability configuration"
Write-Host "PASS: Fresh uninitialized database"
Write-Host "PASS: Fault-test environment acceptance"