param(
    [ValidateSet("Main", "E2EFresh", "PrismaTest")]
    [string]$Target = "Main"
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "target-config.ps1")

$targetConfig = Assert-StandaloneScriptTarget -Target $Target
$envFile = $targetConfig.EnvFile
$container = $targetConfig.Container

$roles = [ordered]@{
    cloud_app = "POSTGRES_APP_PASSWORD"
    cloud_migrator = "POSTGRES_MIGRATOR_PASSWORD"
}

$databases = @(
    "developer_cloud",
    "postgres",
    "template0",
    "template1"
)

$passed = 0

if (-not (Test-Path -LiteralPath $envFile -PathType Leaf)) {
    throw "Environment file missing."
}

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

    if ($secret -cnotmatch "^[a-f0-9]{64}$") {
        throw "Invalid secret format: $key"
    }

    try {
        foreach ($database in $databases) {
            $inputSql = "$secret`nSELECT current_database();"

            $previousPreference = $ErrorActionPreference

            try {
                # Native stderr is expected for negative tests.
                $ErrorActionPreference = "Continue"

                $result = $inputSql |
                    docker exec -i $container sh -c 'IFS= read -r PGPASSWORD; PGPASSWORD=$(printf %s "$PGPASSWORD" | tr -d "\r"); export PGPASSWORD; exec psql -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$0" -d "$1"' $role $database 2>&1

                $exitCode = $LASTEXITCODE
            }
            finally {
                $ErrorActionPreference = $previousPreference
            }

            $output = $result | Out-String

            if ($database -eq "developer_cloud") {
                if ($exitCode -ne 0) {
                    throw "FAIL: Authorized login failed: $role"
                }

                Write-Host "PASS: $role -> $database allowed" -ForegroundColor Green
            }
            else {
                if ($exitCode -eq 0) {
                    throw "FAIL: Unauthorized access: $role -> $database"
                }

                if ($output -notmatch 'pg_hba.conf rejects connection|no pg_hba.conf entry|permission denied for database|not currently accepting connections') {
                    throw "FAIL: Unexpected connection error: $role -> $database"
                }

                Write-Host "PASS: $role -> $database blocked" -ForegroundColor Green
            }

            $passed++
        }
    }
    finally {
        Remove-Variable secret, inputSql, entries -ErrorAction SilentlyContinue
    }
}

if ($passed -ne 8) {
    throw "Incomplete cluster isolation tests."
}

Write-Host ""
Write-Host "PASS: $passed/8 cluster isolation tests" -ForegroundColor Green
