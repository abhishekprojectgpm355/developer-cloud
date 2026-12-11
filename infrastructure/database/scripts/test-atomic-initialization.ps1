param(
    [ValidateSet("E2EFresh")]
    [string]$Target = "E2EFresh"
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "target-config.ps1")

$root = (Resolve-Path (Join-Path $PSScriptRoot "../../..")).Path
Set-Location $root

$targetConfig = Assert-StandaloneScriptTarget -Target $Target
$container = $targetConfig.Container
$volume = $targetConfig.Volume
$project = $targetConfig.Project
$envFile = $targetConfig.EnvFileName
$scriptDir = "infrastructure/database/scripts"

function Assert-Condition {
    param(
        [bool]$Condition,
        [string]$Message
    )

    if (-not $Condition) {
        throw $Message
    }
}

function Read-Secret {
    param([string]$Key)

    $entries = @(Get-Content -LiteralPath $envFile | Where-Object {
        $_.StartsWith("$Key=")
    })

    Assert-Condition ($entries.Count -eq 1) "Missing or duplicate credential: $Key"

    $value = $entries[0].Substring($Key.Length + 1)

    Assert-Condition ($value -cmatch '^[a-f0-9]{64}$') "Invalid credential: $Key"

    return $value
}

function Invoke-BootstrapSql {
    param([string]$Sql)

    $result = $Sql | docker exec -i $container sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -At -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud'

    Assert-Condition ($LASTEXITCODE -eq 0) "Bootstrap SQL execution failed."

    return $result
}

function Get-RoleFingerprint {

    $query = @'
SELECT encode(
    sha256(
        convert_to(
            string_agg(
                rolname || ':' || rolpassword,
                ',' ORDER BY rolname
            ),
            'UTF8'
        )
    ),
    'hex'
)
FROM pg_authid
WHERE rolname IN ('cloud_app', 'cloud_migrator')
HAVING COUNT(*) = 2
AND COUNT(rolpassword) = 2;
'@

    $result = Invoke-BootstrapSql $query
    $value = ($result | Out-String).Trim()

    Assert-Condition ($value -cmatch '^[a-f0-9]{64}$') "Invalid role fingerprint."

    return $value
}

function Test-RoleLogin {
    param(
        [string]$Role,
        [string]$Password
    )

    $query = "SELECT session_user || ':' || current_user || ':' || current_database() || ':' || current_schema();"

    $payload = $Password + "`n" + $query

    $result = $payload | docker exec -i $container sh -c 'IFS= read -r PGPASSWORD; PGPASSWORD=$(printf %s "$PGPASSWORD" | tr -d "\r"); export PGPASSWORD; exec psql -X -w -At -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$0" -d developer_cloud' $Role

    Assert-Condition ($LASTEXITCODE -eq 0) "Role authentication failed: $Role"

    $actual = ($result | Out-String).Trim()

    $expected = "${Role}:${Role}:developer_cloud:cloud"

    Assert-Condition ($actual -ceq $expected) "Unexpected role session: $Role"

    Write-Host "PASS: Actual authenticated session: $Role"
}

Write-Host "STAGE: Container safety"

$raw = docker inspect $container

Assert-Condition ($LASTEXITCODE -eq 0) "Container inspection failed."

$meta = @(($raw | Out-String | ConvertFrom-Json))[0]

Assert-Condition ($meta.State.Running) "Container not running."

Assert-Condition ($meta.State.Health.Status -eq "healthy") "Container not healthy."

Assert-Condition ($meta.HostConfig.NetworkMode -eq "none") "Unexpected network mode."

Assert-Condition ($meta.Config.Labels.'com.docker.compose.project' -eq $project) "Unexpected project."

Assert-Condition ($meta.Config.Labels.'com.docker.compose.service' -eq "postgres") "Unexpected service."

Assert-Condition ($meta.Config.Labels.'developer-cloud.purpose' -eq "compose-fresh-test") "Unexpected purpose."

$mounts = @($meta.Mounts | Where-Object {
    $_.Destination -eq "/var/lib/postgresql/data"
})

Assert-Condition ($mounts.Count -eq 1) "Unexpected data mount count."

Assert-Condition ($mounts[0].Type -eq "volume" -and $mounts[0].Name -eq $volume) "Unexpected data volume."

$bindings = @($meta.HostConfig.PortBindings.PSObject.Properties | Where-Object {
    $_.Value
})

Assert-Condition ($bindings.Count -eq 0) "Published ports detected."

Remove-Variable raw, meta

Write-Host "PASS: Isolated Compose container safety"

Write-Host "STAGE: Credential validation"

$appPassword = Read-Secret "POSTGRES_APP_PASSWORD"
$migratorPassword = Read-Secret "POSTGRES_MIGRATOR_PASSWORD"

Assert-Condition ($appPassword -cne $migratorPassword) "Duplicate restricted-role credentials."

Write-Host "PASS: Restricted-role credential format"

Write-Host "STAGE: Fresh database preflight"

$preflight = @'
SELECT current_database();
SELECT session_user;
SHOW data_checksums;
SELECT COUNT(*) FROM pg_roles
WHERE rolname IN ('cloud_app', 'cloud_migrator');
SELECT COUNT(*) FROM pg_namespace
WHERE nspname = 'cloud';
'@

$result = @(Invoke-BootstrapSql $preflight)

Assert-Condition ($result.Count -eq 5) "Unexpected preflight output."

Assert-Condition ($result[0] -eq "developer_cloud") "Unexpected database."

Assert-Condition ($result[1] -eq "cloud_bootstrap") "Unexpected bootstrap role."

Assert-Condition ($result[2] -eq "on") "Checksums disabled."

Assert-Condition ($result[3] -eq "0") "Restricted roles already exist."

Assert-Condition ($result[4] -eq "0") "Cloud schema already exists."

Write-Host "PASS: Fresh initialization state"

Write-Host "STAGE: Atomic initialization"

$sqlPath = Join-Path $scriptDir "initialize-database.sql"

$sql = Get-Content -LiteralPath $sqlPath -Raw

Assert-Condition (-not [string]::IsNullOrWhiteSpace($sql)) "Initialization SQL empty."

$header = @(
    "\set expected_state 'ANY'"
    "\set app_password '$appPassword'"
    "\set migrator_password '$migratorPassword'"
) -join "`n"

$payload = $header + "`n" + $sql

$previousPreference = $ErrorActionPreference

try {
    $ErrorActionPreference = "Continue"

    $result = $payload | docker exec -i $container sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud' 2>&1

    $exitCode = $LASTEXITCODE
}
finally {
    $ErrorActionPreference = $previousPreference
    Remove-Variable payload, header
}

Assert-Condition ($exitCode -eq 0) "Atomic initialization failed. Raw output withheld to protect credentials."

$output = $result | Out-String

Assert-Condition ($output -match 'INIT_STATE: FRESH') "Fresh branch not selected."

Assert-Condition ($output -notmatch 'INIT_STATE: EXISTING') "Unexpected existing branch."

Assert-Condition ($output -match 'PASS: Initialization transaction completed') "Transaction completion missing."

Remove-Variable result, output

Write-Host "PASS: Fresh initialization branch"
Write-Host "PASS: Atomic provisioning committed"

Write-Host "STAGE: Security regression"

$files = @(
    "verify-authentication.sql"
    "verify-roles.sql"
    "test-permissions.sql"
)

foreach ($file in $files) {

    $query = Get-Content (Join-Path $scriptDir $file) -Raw

    $query | docker exec -i $container sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -v ON_ERROR_STOP=1 -U cloud_bootstrap -d developer_cloud'

    Assert-Condition ($LASTEXITCODE -eq 0) "Security regression failed: $file"

    Write-Host "PASS: $file"
}

Write-Host "STAGE: Actual role authentication"

Test-RoleLogin "cloud_app" $appPassword
Test-RoleLogin "cloud_migrator" $migratorPassword

Write-Host "STAGE: Repeated initialization"

$before = Get-RoleFingerprint

$result = Invoke-BootstrapSql ("\set expected_state 'ANY'`n" + $sql)
$output = $result | Out-String

Assert-Condition ($output -match 'INIT_STATE: EXISTING') "Existing branch not selected."

Assert-Condition ($output -notmatch 'INIT_STATE: FRESH') "Unexpected fresh branch."

Assert-Condition ($output -match 'PASS: Initialization transaction completed') "Repeat transaction failed."

$after = Get-RoleFingerprint

Assert-Condition ($before -ceq $after) "Credential verifiers changed."

Remove-Variable before, after

Write-Host "PASS: Existing initialization branch"
Write-Host "PASS: Stored credential verifiers unchanged"

Write-Host "STAGE: Post-repeat authentication"

Test-RoleLogin "cloud_app" $appPassword
Test-RoleLogin "cloud_migrator" $migratorPassword

Remove-Variable appPassword, migratorPassword

Write-Host "PASS: Original credentials remain valid"
Write-Host "PASS: Atomic initialization test completed"