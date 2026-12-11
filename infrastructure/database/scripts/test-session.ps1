param(
    [ValidateSet("Main", "E2EFresh", "PrismaTest")]
    [string]$Target = "Main"
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "target-config.ps1")

$targetConfig = Assert-StandaloneScriptTarget -Target $Target
$container = $targetConfig.Container
$envFile = $targetConfig.EnvFile

$roles = [ordered]@{
    cloud_app = "POSTGRES_APP_PASSWORD"
    cloud_migrator = "POSTGRES_MIGRATOR_PASSWORD"
}

$sql = @"
SELECT session_user, current_user;

DO `$`$
BEGIN
    IF session_user <> current_user THEN
        RAISE EXCEPTION 'FAIL: Unexpected session identity';
    END IF;

    IF session_user NOT IN (
        'cloud_app', 'cloud_migrator'
    ) THEN
        RAISE EXCEPTION 'FAIL: Unexpected session role';
    END IF;

    BEGIN
        EXECUTE 'SET ROLE cloud_bootstrap';

        RAISE EXCEPTION
            'FAIL: Bootstrap privilege escalation';

    EXCEPTION
        WHEN insufficient_privilege THEN
            RAISE NOTICE
                'PASS: Bootstrap escalation blocked';
    END;

    IF session_user = 'cloud_app' THEN
        BEGIN
            EXECUTE 'SET ROLE cloud_migrator';

            RAISE EXCEPTION
                'FAIL: Migrator privilege escalation';

        EXCEPTION
            WHEN insufficient_privilege THEN
                RAISE NOTICE
                    'PASS: Migrator escalation blocked';
        END;
    END IF;
END
`$`$;
"@

foreach ($role in $roles.Keys) {
    $key = $roles[$role]

    $entries = @(
        Get-Content -LiteralPath $envFile |
            Where-Object { $_ -match "^${key}=" }
    )

    if ($entries.Count -ne 1) {
        throw "Missing or duplicate secret: $key"
    }

    $secret = $entries[0].Substring($key.Length + 1)

    if ($secret -cnotmatch '^[a-f0-9]{64}$') {
        throw "Invalid secret format: $key"
    }

    try {
        $inputSql = "$secret`n$sql"

        $inputSql |
            docker exec -i $container sh -c 'IFS= read -r PGPASSWORD; PGPASSWORD=$(printf %s "$PGPASSWORD" | tr -d "\r"); export PGPASSWORD; exec psql -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$0" -d developer_cloud' $role

        if ($LASTEXITCODE -ne 0) {
            throw "Session security test failed: $role"
        }

        Write-Host "PASS: $role session security"
    }
    finally {
        Remove-Variable secret, inputSql, entries -ErrorAction SilentlyContinue
    }
}

Write-Host "PASS: Actual session security tests"
