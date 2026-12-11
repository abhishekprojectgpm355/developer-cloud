param(
    [Parameter(Mandatory = $true)]
    [string]$Target,

    [ValidateSet('Fixture', 'FixtureFail')]
    [string]$ConfigProfile = 'Fixture',

    [switch]$DryRun,

    [string]$InvocationMarkerPath
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Assert-NoPrismaOrDatabaseEnvOverrides {
    $processVars = [Environment]::GetEnvironmentVariables('Process')
    foreach ($name in $processVars.Keys) {
        if ($name -ieq 'DATABASE_URL' -or $name -imatch '^PRISMA_') {
            throw "Unexpected process environment override detected: $name"
        }
    }
}

function Assert-NoReparsePointInPath {
    param(
        [Parameter(Mandatory = $true)][string]$RootPath,
        [Parameter(Mandatory = $true)][string]$FullTargetPath
    )

    $rootNormalized = [System.IO.Path]::GetFullPath($RootPath).TrimEnd('\', '/')
    $targetNormalized = [System.IO.Path]::GetFullPath($FullTargetPath)

    if (-not $targetNormalized.StartsWith($rootNormalized + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw 'Config path escapes repository root.'
    }

    $relative = $targetNormalized.Substring($rootNormalized.Length).TrimStart('\', '/')
    $segments = $relative -split '[\\/]'
    $current = $rootNormalized

    $rootItem = Get-Item -LiteralPath $rootNormalized -Force
    if (($rootItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw 'Repository root must not be a reparse point.'
    }

    foreach ($segment in $segments) {
        if ([string]::IsNullOrWhiteSpace($segment)) {
            continue
        }
        $current = Join-Path $current $segment
        if (-not (Test-Path -LiteralPath $current)) {
            throw "Approved Prisma config path segment missing: $segment"
        }
        $item = Get-Item -LiteralPath $current -Force
        if (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
            throw "Reparse point or symlink detected in config path: $segment"
        }
    }
}

function Resolve-ApprovedPrismaConfigPath {
    param(
        [Parameter(Mandatory = $true)][string]$RootPath,
        [Parameter(Mandatory = $true)][string]$Profile
    )

    $approvedProfiles = @{
        'Fixture'     = 'packages/database-migrations/prisma/fixture/prisma.config.ts'
        'FixtureFail' = 'packages/database-migrations/prisma/fixture-exec-fail/prisma.config.ts'
    }

    if (-not $approvedProfiles.ContainsKey($Profile)) {
        throw "Unapproved Prisma config profile: $Profile"
    }

    $relativeConfig = $approvedProfiles[$Profile]

    if ($relativeConfig -ieq 'packages/database-migrations/prisma.config.ts' -or $relativeConfig -imatch 'prisma[\\/]migrations') {
        throw 'Canonical migration profile is forbidden for migration deployment.'
    }

    if ($relativeConfig.StartsWith('\\') -or $relativeConfig.Contains('..') -or $relativeConfig.Contains(':')) {
        throw 'Unsafe relative Prisma config path.'
    }

    $rootFull = [System.IO.Path]::GetFullPath($RootPath)
    $candidateFull = [System.IO.Path]::GetFullPath((Join-Path $rootFull $relativeConfig))

    Assert-NoReparsePointInPath -RootPath $rootFull -FullTargetPath $candidateFull

    if (-not (Test-Path -LiteralPath $candidateFull -PathType Leaf)) {
        throw "Approved Prisma config file not found: $relativeConfig"
    }

    return @{
        Profile      = $Profile
        RelativePath = $relativeConfig
        FullPath     = $candidateFull
    }
}

if ($Target -cne 'PrismaTest') {
    throw "Unauthorized migration target '$Target'. Only disposable 'PrismaTest' is permitted in this sprint."
}

. (Join-Path $PSScriptRoot 'target-config.ps1')

Assert-NoProcessOverrides
Assert-NoPrismaOrDatabaseEnvOverrides

$targetInfo = Get-DatabaseTargetConfig -Target 'PrismaTest'
$root = $targetInfo.Root
$resolvedConfig = Resolve-ApprovedPrismaConfigPath -RootPath $root -Profile $ConfigProfile

if ($DryRun) {
    Write-Host "DRY-RUN PASS: Validated Target=PrismaTest, Profile=$($resolvedConfig.Profile), Config=$($resolvedConfig.RelativePath)"
    exit 0
}

$targetConfig = Assert-StandaloneScriptTarget -Target 'PrismaTest'
$config = Read-ValidatedEnvFile -EnvFilePath $targetConfig.EnvFile

$migratorUser = $config['POSTGRES_MIGRATOR_USER']
$migratorPass = $config['POSTGRES_MIGRATOR_PASSWORD']
$dbHost = $config['POSTGRES_HOST']
$dbPort = $config['POSTGRES_PORT']
$dbName = $config['POSTGRES_DB']

if ($migratorUser -cne 'cloud_migrator') {
    throw 'Unexpected migration user; expected cloud_migrator.'
}
if ([string]::IsNullOrWhiteSpace($migratorPass) -or $migratorPass -cnotmatch '^[a-f0-9]{64}$') {
    throw 'Invalid POSTGRES_MIGRATOR_PASSWORD.'
}
if ($dbHost -cne '127.0.0.1' -or $dbPort -cne '55432' -or $dbName -cne 'developer_cloud') {
    throw 'Unexpected PrismaTest target host, port, or database.'
}

$encodedUser = [System.Uri]::EscapeDataString($migratorUser)
$encodedPass = [System.Uri]::EscapeDataString($migratorPass)
$encodedDb = [System.Uri]::EscapeDataString($dbName)
$migrationUrl = "postgresql://${encodedUser}:${encodedPass}@${dbHost}:${dbPort}/${encodedDb}?schema=cloud"

Push-Location $root
try {
    if (-not [string]::IsNullOrWhiteSpace($InvocationMarkerPath)) {
        Set-Content -LiteralPath $InvocationMarkerPath -Value "invoked:$($resolvedConfig.RelativePath)" -NoNewline
    }

    $env:PRISMA_MIGRATION_DATABASE_URL = $migrationUrl
    & pnpm --filter @cloud/database-migrations exec prisma migrate deploy --config $resolvedConfig.FullPath
    if ($LASTEXITCODE -ne 0) {
        throw "prisma migrate deploy failed ($LASTEXITCODE)"
    }
    Write-Host "PASS: Prisma migrate deploy completed against PrismaTest ($($resolvedConfig.Profile))"
}
finally {
    Remove-Item Env:PRISMA_MIGRATION_DATABASE_URL -ErrorAction SilentlyContinue
    $config.Clear()
    Remove-Variable migratorPass, encodedPass, migrationUrl -ErrorAction SilentlyContinue
    Pop-Location
}
