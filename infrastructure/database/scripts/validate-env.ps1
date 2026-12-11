param(
    [ValidateSet("Main", "E2EFresh", "PrismaTest")]
    [string]$Target = "Main"
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

. (Join-Path $PSScriptRoot "target-config.ps1")

Assert-NoProcessOverrides

$targetConfig = Get-DatabaseTargetConfig -Target $Target
$root = $targetConfig.Root
$envFile = $targetConfig.EnvFile
$envFileName = $targetConfig.EnvFileName

$config = @{}

try {
    $config = Read-ValidatedEnvFile -EnvFilePath $envFile

    $requiredKeys = @(
        "POSTGRES_IMAGE",
        "POSTGRES_HOST",
        "POSTGRES_PORT",
        "POSTGRES_DB",
        "POSTGRES_USER",
        "POSTGRES_PASSWORD",
        "POSTGRES_APP_USER",
        "POSTGRES_APP_PASSWORD",
        "POSTGRES_MIGRATOR_USER",
        "POSTGRES_MIGRATOR_PASSWORD"
    )

    foreach ($key in $requiredKeys) {
        if (
            -not $config.ContainsKey($key) -or
            [string]::IsNullOrWhiteSpace($config[$key])
        ) {
            throw "Missing required variable: $key"
        }
    }

    $passwordKeys = @(
        "POSTGRES_PASSWORD",
        "POSTGRES_APP_PASSWORD",
        "POSTGRES_MIGRATOR_PASSWORD"
    )

    foreach ($key in $passwordKeys) {
        if ($config[$key] -cnotmatch '^[a-f0-9]{64}$') {
            throw "Invalid password format: $key"
        }
    }

    $uniquePasswords = @(
        $passwordKeys |
            ForEach-Object { $config[$_] } |
            Sort-Object -Unique
    )

    if ($uniquePasswords.Count -ne 3) {
        throw "Database credentials must be independent."
    }

    Assert-ApprovedPostgresImage -Image $config["POSTGRES_IMAGE"]

    $expectedPort = if ($Target -eq "PrismaTest") { "55432" } else { "5432" }
    $expectedValues = @{
        POSTGRES_HOST = "127.0.0.1"
        POSTGRES_PORT = $expectedPort
        POSTGRES_DB = "developer_cloud"
        POSTGRES_USER = "cloud_bootstrap"
        POSTGRES_APP_USER = "cloud_app"
        POSTGRES_MIGRATOR_USER = "cloud_migrator"
    }

    foreach ($key in $expectedValues.Keys) {
        if ($config[$key] -cne $expectedValues[$key]) {
            throw "Unexpected configuration: $key"
        }
    }

    $gitExe = "C:\Program Files\Git\cmd\git.exe"

    if (-not (Test-Path $gitExe)) {
        throw "Git executable missing."
    }

    if (-not (Test-Path (Join-Path $root ".git"))) {
        throw "Git repository not initialized."
    }

    & $gitExe -C $root check-ignore -q $envFileName

    if ($LASTEXITCODE -ne 0) {
        throw "Environment file is not protected by Git ignore."
    }

    $tracked = & $gitExe -C $root ls-files -- $envFileName

    if ($LASTEXITCODE -ne 0) {
        throw "Git tracking verification failed."
    }

    if ($tracked) {
        throw "Environment file is tracked by Git."
    }

    Write-Host "PASS: No process environment overrides"
    Write-Host "PASS: Required environment variables"
    Write-Host "PASS: Independent database credentials"
    Write-Host "PASS: Immutable PostgreSQL image reference"
    Write-Host "PASS: Local database configuration"
    Write-Host "PASS: Git environment protection"
    Write-Host "PASS: Environment validation complete"
}
finally {
    if ($config) { $config.Clear() }
    Remove-Variable uniquePasswords -ErrorAction SilentlyContinue
}
