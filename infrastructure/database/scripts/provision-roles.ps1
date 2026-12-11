
$ErrorActionPreference = "Stop"

$root = (Resolve-Path (
    Join-Path $PSScriptRoot "../../.."
)).Path

$envFile = Join-Path $root ".env"
$sqlFile = Join-Path $PSScriptRoot "provision-roles.sql"

if (-not (Test-Path $envFile -PathType Leaf)) {
    throw "Environment file not found."
}

if (-not (Test-Path $sqlFile -PathType Leaf)) {
    throw "Provisioning SQL file not found."
}

$requiredKeys = @(
    "POSTGRES_APP_PASSWORD",
    "POSTGRES_MIGRATOR_PASSWORD"
)

$secrets = @{}

foreach ($key in $requiredKeys) {
    $matchesFound = @(
        Get-Content $envFile |
            Where-Object { $_ -match "^${key}=" }
    )

    if ($matchesFound.Count -ne 1) {
        throw "Missing or duplicate variable: $key"
    }

    $value = $matchesFound[0].Substring(
        $key.Length + 1
    )

    if ($value -cnotmatch "^[a-f0-9]{64}$") {
        throw "Invalid secret format: $key"
    }

    $secrets[$key] = $value
}

$header = @"
\set app_password '$($secrets["POSTGRES_APP_PASSWORD"])'
\set migrator_password '$($secrets["POSTGRES_MIGRATOR_PASSWORD"])'
"@

$sql = Get-Content $sqlFile -Raw

try {
    ($header + "`n" + $sql) |
        docker exec -i developer-cloud-postgres-1 sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -q -v ON_ERROR_STOP=1 -U cloud_bootstrap -d developer_cloud'

    if ($LASTEXITCODE -ne 0) {
        throw "Database role provisioning failed."
    }

    Write-Host "PASS: Database roles provisioned."
}
finally {
    $secrets.Clear()
    Remove-Variable header, value -ErrorAction SilentlyContinue
}
