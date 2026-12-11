param(
    [ValidateSet("E2EFresh")]
    [string]$Target = "E2EFresh"
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

. (Join-Path $PSScriptRoot "target-config.ps1")

$root = (Resolve-Path (Join-Path $PSScriptRoot "../../..")).Path
Set-Location $root

$targetConfig = Assert-StandaloneScriptTarget -Target $Target
$container = $targetConfig.Container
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

function Invoke-TestSql {
    param([string]$Sql)

    $previousPreference = $ErrorActionPreference

    try {
        $ErrorActionPreference = "Continue"

        $result = $Sql | docker exec -i $container sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -At -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud' 2>&1

        $exitCode = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previousPreference
    }

    return [PSCustomObject]@{
        ExitCode = $exitCode
        Output = ($result | Out-String).Trim()
    }
}

function Invoke-RequiredSql {
    param([string]$Sql)

    $result = Invoke-TestSql $Sql

    Assert-Condition ($result.ExitCode -eq 0) "Required SQL failed. Raw output withheld."

    return $result.Output
}

function New-TestPassword {

    $bytes = New-Object byte[] 32

    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()

    try {
        $rng.GetBytes($bytes)

        return [BitConverter]::ToString($bytes).Replace("-", "").ToLowerInvariant()
    }
    finally {
        $rng.Dispose()

        [Array]::Clear($bytes, 0, $bytes.Length)
    }
}

function Get-CatalogFingerprint {

    $query = @'
SELECT encode(
    sha256(
        convert_to(
            jsonb_build_object(
                'roles', (
                    SELECT jsonb_agg(
                        to_jsonb(r) ORDER BY r.rolname
                    )
                    FROM pg_roles r
                    WHERE rolname IN (
                        'cloud_app',
                        'cloud_migrator'
                    )
                ),
                'schemas', (
                    SELECT jsonb_agg(
                        to_jsonb(n) ORDER BY n.nspname
                    )
                    FROM pg_namespace n
                    WHERE nspname IN ('public', 'cloud')
                ),
                'databases', (
                    SELECT jsonb_agg(
                        to_jsonb(d) ORDER BY d.datname
                    )
                    FROM pg_database d
                ),
                'role_settings', (
                    SELECT jsonb_agg(
                        to_jsonb(s)
                        ORDER BY s.setdatabase, s.setrole
                    )
                    FROM pg_db_role_setting s
                ),
                'default_acl', (
                    SELECT jsonb_agg(
                        to_jsonb(a) ORDER BY a.oid
                    )
                    FROM pg_default_acl a
                ),
                'memberships', (
                    SELECT jsonb_agg(
                        to_jsonb(m) ORDER BY m.oid
                    )
                    FROM pg_auth_members m
                )
            )::text,
            'UTF8'
        )
    ),
    'hex'
);
'@

    $value = Invoke-RequiredSql $query

    Assert-Condition ($value -cmatch '^[a-f0-9]{64}$') "Invalid catalog fingerprint."

    return $value
}

function Assert-FreshState {

    $query = @'
SELECT
    (
        SELECT COUNT(*)
        FROM pg_roles
        WHERE rolname IN (
            'cloud_app',
            'cloud_migrator'
        )
    )::text
    || ':' ||
    (
        SELECT COUNT(*)
        FROM pg_namespace
        WHERE nspname = 'cloud'
    )::text;
'@

    $value = Invoke-RequiredSql $query

    Assert-Condition ($value -ceq "0:0") "Database is not in fresh state."
}

function Test-PartialState {
    param(
        [string]$Name,
        [string]$SetupSql,
        [string]$CleanupSql
    )

    Write-Host "TEST: $Name"

    Assert-FreshState

    $baseline = Get-CatalogFingerprint

    $null = Invoke-RequiredSql $SetupSql

    $partialBefore = Get-CatalogFingerprint

    $result = Invoke-TestSql ("\set expected_state 'ANY'`n" + $script:initializationSql)

    Assert-Condition ($result.ExitCode -eq 3) "Unexpected initialization exit code."

    Assert-Condition (
        $result.Output -match 'Partial or inconsistent initialization detected'
    ) "Expected partial-state rejection missing."

    Assert-Condition (
        $result.Output -notmatch 'PASS: Initialization transaction completed'
    ) "Unexpected successful initialization."

    $partialAfter = Get-CatalogFingerprint

    Assert-Condition (
        $partialBefore -ceq $partialAfter
    ) "Partial database state unexpectedly changed."

    Write-Host "PASS: Partial initialization rejected"
    Write-Host "PASS: Partial state unchanged"

    $null = Invoke-RequiredSql $CleanupSql

    Assert-FreshState

    $afterCleanup = Get-CatalogFingerprint

    Assert-Condition (
        $baseline -ceq $afterCleanup
    ) "Original catalog state not restored."

    Write-Host "PASS: Test fixture removed"
    Write-Host "PASS: Original catalog restored"
    Write-Host "PASS: $Name"
}

Write-Host "STAGE: Disposable target safety verification"

$checksums = Invoke-RequiredSql "SHOW data_checksums;"
Assert-Condition ($checksums -ceq "on") "Data checksums must be enabled on disposable fault-test target."

Write-Host "STAGE: Initialization SQL validation"

$sqlPath = Join-Path $scriptDir "initialize-database.sql"

$originalHash = (Get-FileHash $sqlPath -Algorithm SHA256).Hash

$script:initializationSql = Get-Content -LiteralPath $sqlPath -Raw

Assert-Condition (
    -not [string]::IsNullOrWhiteSpace($script:initializationSql)
) "Initialization SQL is empty."

Assert-Condition (
    $script:initializationSql -match 'INIT_STATE: FRESH'
) "Fresh branch missing."

Assert-Condition (
    $script:initializationSql -match 'INIT_STATE: EXISTING'
) "Existing branch missing."

Assert-Condition (
    $script:initializationSql -match 'Partial or inconsistent initialization detected'
) "Partial-state guard missing."

Assert-FreshState

$initialFingerprint = Get-CatalogFingerprint

Write-Host "PASS: Fresh catalog baseline captured"

Write-Host "STAGE: Partial initialization rejection"

Test-PartialState `
    -Name "FT-01: Only cloud_app exists" `
    -SetupSql "CREATE ROLE cloud_app NOLOGIN;" `
    -CleanupSql "DROP ROLE cloud_app;"

Test-PartialState `
    -Name "FT-02: Only cloud_migrator exists" `
    -SetupSql "CREATE ROLE cloud_migrator NOLOGIN;" `
    -CleanupSql "DROP ROLE cloud_migrator;"

Test-PartialState `
    -Name "FT-03: Cloud schema without roles" `
    -SetupSql "CREATE SCHEMA cloud;" `
    -CleanupSql "DROP SCHEMA cloud RESTRICT;"

Test-PartialState `
    -Name "FT-04: Both roles without schema" `
    -SetupSql "BEGIN; CREATE ROLE cloud_app NOLOGIN; CREATE ROLE cloud_migrator NOLOGIN; COMMIT;" `
    -CleanupSql "BEGIN; DROP ROLE cloud_app; DROP ROLE cloud_migrator; COMMIT;"

Write-Host "PASS: All four partial-state tests"

Write-Host "STAGE: Forced transaction rollback"

Assert-FreshState

$beforeRollback = Get-CatalogFingerprint

$commitPattern = '(?m)^[ \t]*COMMIT;[ \t]*\r?$'

$commitMatches = [regex]::Matches(
    $script:initializationSql,
    $commitPattern
)

Assert-Condition (
    $commitMatches.Count -eq 1
) "Expected exactly one COMMIT statement."

$forcedFailure = @'
DO $fault$
BEGIN
    IF (
        SELECT COUNT(*)
        FROM pg_roles
        WHERE rolname IN (
            'cloud_app',
            'cloud_migrator'
        )
    ) <> 2 THEN
        RAISE EXCEPTION 'FAULT_PRECONDITION_FAILED';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_namespace
        WHERE nspname = 'cloud'
    ) THEN
        RAISE EXCEPTION 'FAULT_PRECONDITION_FAILED';
    END IF;

    RAISE EXCEPTION 'INTENTIONAL_FAULT_BEFORE_COMMIT';
END
$fault$;
'@

$commit = $commitMatches[0]

$faultSql = $script:initializationSql.Insert(
    $commit.Index,
    $forcedFailure + "`n"
)

$appPassword = New-TestPassword

do {
    $migratorPassword = New-TestPassword
} while ($migratorPassword -ceq $appPassword)

$header = @(
    "\set expected_state 'ANY'"
    "\set app_password '$appPassword'"
    "\set migrator_password '$migratorPassword'"
) -join "`n"

$payload = $header + "`n" + $faultSql

try {
    $result = Invoke-TestSql $payload

    Assert-Condition (
        $result.ExitCode -eq 3
    ) "Unexpected forced-failure exit code."

    Assert-Condition (
        $result.Output -match 'INIT_STATE: FRESH'
    ) "Fresh branch was not executed."

    Assert-Condition (
        $result.Output -match 'INTENTIONAL_FAULT_BEFORE_COMMIT'
    ) "Intentional fault was not reached."

    Assert-Condition (
        $result.Output -notmatch 'FAULT_PRECONDITION_FAILED'
    ) "Provisioning did not reach expected state."

    Assert-Condition (
        $result.Output -notmatch 'PASS: Initialization transaction completed'
    ) "Unexpected successful commit."

    Write-Host "PASS: Provisioning reached pre-commit state"
    Write-Host "PASS: Intentional failure triggered"
    Write-Host "PASS: Transaction completion prevented"
}
finally {
    Remove-Variable appPassword, migratorPassword, header, payload
}

Assert-FreshState

$afterRollback = Get-CatalogFingerprint

Assert-Condition (
    $beforeRollback -ceq $afterRollback
) "Catalog changed after forced rollback."

Write-Host "PASS: No residual restricted roles"
Write-Host "PASS: No residual cloud schema"
Write-Host "PASS: Catalog fingerprint unchanged"
Write-Host "PASS: Forced transaction rollback"

Write-Host "STAGE: Final integrity verification"

$finalFingerprint = Get-CatalogFingerprint

Assert-Condition (
    $initialFingerprint -ceq $finalFingerprint
) "Final catalog differs from original baseline."

Assert-Condition (
    (Get-FileHash $sqlPath -Algorithm SHA256).Hash -ceq $originalHash
) "Original initialization SQL changed."

Assert-FreshState

Write-Host "PASS: Original initialization SQL unchanged"
Write-Host "PASS: Original fresh catalog preserved"
Write-Host "PASS: Initialization failure tests completed"