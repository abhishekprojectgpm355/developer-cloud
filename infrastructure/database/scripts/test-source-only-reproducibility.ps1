$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
$tempWorkspace = Join-Path $env:TEMP ("dc-r1-repro-" + [guid]::NewGuid().ToString('N').Substring(0, 10))

function Copy-SourceDirectoryFiltered {
    param(
        [string]$SourceDir,
        [string]$DestDir
    )

    if (-not (Test-Path -LiteralPath $SourceDir)) {
        return
    }

    $excludedDirs = @('node_modules', 'dist', 'generated', '.next', '.turbo', 'backups')
    New-Item -ItemType Directory -Path $DestDir -Force | Out-Null

    foreach ($item in Get-ChildItem -LiteralPath $SourceDir -Force) {
        if ($item.PSIsContainer) {
            if ($excludedDirs -icontains $item.Name) {
                continue
            }
            Copy-SourceDirectoryFiltered -SourceDir $item.FullName -DestDir (Join-Path $DestDir $item.Name)
        }
        else {
            if ($item.Name -imatch '^\.env' -or $item.Name -imatch '\.(log|bak)$') {
                continue
            }
            Copy-Item -LiteralPath $item.FullName -Destination (Join-Path $DestDir $item.Name) -Force
        }
    }
}

Write-Host "=== PR-05 Clean Source-Only Reproducibility Proof ==="
Write-Host "Temp workspace: $tempWorkspace"

try {
    New-Item -ItemType Directory -Path $tempWorkspace -Force | Out-Null

    $rootFiles = @('.gitignore', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'turbo.json')
    foreach ($rf in $rootFiles) {
        $src = Join-Path $root $rf
        if (Test-Path -LiteralPath $src) {
            Copy-Item -LiteralPath $src -Destination (Join-Path $tempWorkspace $rf) -Force
        }
    }

    Copy-SourceDirectoryFiltered -SourceDir (Join-Path $root 'apps/api') -DestDir (Join-Path $tempWorkspace 'apps/api')
    Copy-SourceDirectoryFiltered -SourceDir (Join-Path $root 'apps/web') -DestDir (Join-Path $tempWorkspace 'apps/web')
    Copy-SourceDirectoryFiltered -SourceDir (Join-Path $root 'packages/database') -DestDir (Join-Path $tempWorkspace 'packages/database')
    Copy-SourceDirectoryFiltered -SourceDir (Join-Path $root 'packages/database-migrations') -DestDir (Join-Path $tempWorkspace 'packages/database-migrations')

    # Verify clean slate before install
    $forbiddenPrePaths = @(
        (Join-Path $tempWorkspace 'node_modules'),
        (Join-Path $tempWorkspace 'packages/database/src/generated'),
        (Join-Path $tempWorkspace 'packages/database/dist'),
        (Join-Path $tempWorkspace 'apps/api/dist'),
        (Join-Path $tempWorkspace '.env'),
        (Join-Path $tempWorkspace '.env.prisma-test')
    )
    foreach ($fp in $forbiddenPrePaths) {
        if (Test-Path -LiteralPath $fp) {
            throw "Clean source-only workspace unexpectedly contains: $fp"
        }
    }
    Write-Host 'PASS: Clean source-only workspace verified (no .env*, node_modules, generated, or dist).'

    Push-Location $tempWorkspace
    try {
        & pnpm install --frozen-lockfile --prefer-offline
        if ($LASTEXITCODE -ne 0) { throw "pnpm install --frozen-lockfile failed ($LASTEXITCODE)" }

        & pnpm --filter @cloud/database-migrations exec prisma validate --config prisma.config.ts
        if ($LASTEXITCODE -ne 0) { throw "prisma validate (canonical) failed ($LASTEXITCODE)" }

        & pnpm --filter @cloud/database-migrations exec prisma validate --config prisma/fixture/prisma.config.ts
        if ($LASTEXITCODE -ne 0) { throw "prisma validate (fixture) failed ($LASTEXITCODE)" }

        & pnpm --filter @cloud/database-migrations exec prisma validate --config prisma/fixture-exec-fail/prisma.config.ts
        if ($LASTEXITCODE -ne 0) { throw "prisma validate (fixture-exec-fail) failed ($LASTEXITCODE)" }

        # R1-G05: Run root build directly WITHOUT manual prisma generate first
        & pnpm turbo build --force
        if ($LASTEXITCODE -ne 0) { throw "pnpm turbo build --force failed ($LASTEXITCODE)" }

        & pnpm turbo typecheck
        if ($LASTEXITCODE -ne 0) { throw "pnpm turbo typecheck failed ($LASTEXITCODE)" }

        & pnpm --filter @cloud/database test
        if ($LASTEXITCODE -ne 0) { throw "pnpm --filter @cloud/database test failed ($LASTEXITCODE)" }

        & node -e "const db = require('./packages/database/dist/index.js'); if (typeof db.createDatabaseClient !== 'function' || typeof db.validateRuntimeDatabaseConfig !== 'function') process.exit(1);"
        if ($LASTEXITCODE -ne 0) { throw "CJS import smoke check failed ($LASTEXITCODE)" }

        Write-Host 'PASS: PR-05 clean source-only workspace reproducibility proof succeeded.'
    }
    finally {
        Pop-Location
    }
}
finally {
    if (Test-Path -LiteralPath $tempWorkspace) {
        Remove-Item -LiteralPath $tempWorkspace -Recurse -Force -ErrorAction SilentlyContinue
    }
}
