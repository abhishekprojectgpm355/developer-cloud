param(
    [ValidateSet("Verify", "Start", "Initialize")]
    [string]$Mode = "Verify",
    [ValidateSet("Main", "E2EFresh", "PrismaTest")]
    [string]$Target = "Main",
    [ValidateSet("", "Existing", "Fresh", "Any")]
    [string]$ExpectedState = ""
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

. (Join-Path $PSScriptRoot "target-config.ps1")

$targetConfig = Get-DatabaseTargetConfig -Target $Target
if ([string]::IsNullOrEmpty($ExpectedState)) {
    $ExpectedState = $targetConfig.DefaultExpectedState
}
if ($Target -eq "Main" -and $ExpectedState -ne "Existing") {
    throw "Main target requires ExpectedState = Existing."
}

$root = $targetConfig.Root
$container = $targetConfig.Container
$envFile = $targetConfig.EnvFile

$composeArgs = @("--env-file", $envFile, "-p", $targetConfig.Project)
foreach ($file in $targetConfig.ComposeFiles) {
    $composeArgs += @("-f", $file)
}

$timer = [Diagnostics.Stopwatch]::StartNew()
$results = New-Object System.Collections.ArrayList

function Invoke-Stage {
    param(
        [string]$Name,
        [scriptblock]$Action
    )

    Write-Host ""
    Write-Host "STAGE: $Name" -ForegroundColor Cyan

    $stageTimer = [Diagnostics.Stopwatch]::StartNew()

    try {
        & $Action

        [void]$results.Add([PSCustomObject]@{
            Stage = $Name
            Status = "PASS"
            Seconds = [Math]::Round(
                $stageTimer.Elapsed.TotalSeconds, 2
            )
        })
    }
    catch {
        [void]$results.Add([PSCustomObject]@{
            Stage = $Name
            Status = "FAIL"
            Seconds = [Math]::Round(
                $stageTimer.Elapsed.TotalSeconds, 2
            )
        })

        throw
    }
}

function Invoke-ChildScript {
    param(
        [string]$Name,
        [string[]]$Arguments = @()
    )

    $path = Join-Path $PSScriptRoot $Name

    & powershell.exe -NoProfile -File $path @Arguments

    if ($LASTEXITCODE -ne 0) {
        throw "Script failed: $Name"
    }
}

function Invoke-DatabaseSql {
    param([string]$Name)

    $path = Join-Path $PSScriptRoot $Name
    $sql = Get-Content -LiteralPath $path -Raw
    $res = Invoke-BootstrapPsql -Container $container -Sql $sql
    if (-not [string]::IsNullOrWhiteSpace($res.Output)) {
        Write-Host $res.Output
    }
    if ($res.Code -ne 0) {
        throw "SQL execution failed: $Name"
    }
}

Push-Location $root
$envConfig = @{}

try {
    Write-Host "Developer Cloud - Database Bootstrap"
    Write-Host "Execution mode: $Mode"
    Write-Host "Target profile: $Target"

    Invoke-Stage "Preflight validation" {
        Assert-NoProcessOverrides

        Get-Command docker -ErrorAction Stop | Out-Null

        docker info --format '{{.ServerVersion}}'
        if ($LASTEXITCODE -ne 0) {
            throw "Docker engine unavailable."
        }

        Assert-DockerContextAndEndpoint

        docker compose version
        if ($LASTEXITCODE -ne 0) {
            throw "Docker Compose unavailable."
        }

        $requiredFiles = @(
            "target-config.ps1",
            "validate-env.ps1",
            "initialize-database.ps1",
            "initialize-database.sql",
            "verify-authentication.sql",
            "verify-roles.sql",
            "test-permissions.ps1",
            "test-permissions.sql",
            "test-session.ps1",
            "test-cluster-isolation.ps1"
        )

        foreach ($file in $requiredFiles) {
            if (-not (Test-Path (Join-Path $PSScriptRoot $file) -PathType Leaf)) {
                throw "Required file missing: $file"
            }
        }
    }

    Invoke-Stage "Environment validation" {
        Invoke-ChildScript "validate-env.ps1" @("-Target", $Target)
        $script:envConfig = Read-ValidatedEnvFile -EnvFilePath $envFile
    }

    Invoke-Stage "Compose validation" {
        $raw = docker compose @composeArgs config --format json
        if ($LASTEXITCODE -ne 0) {
            throw "Invalid Compose configuration."
        }

        $config = $raw | Out-String | ConvertFrom-Json

        try {
            Assert-ResolvedComposeConfig -Config $config -TargetConfig $targetConfig -EnvConfig $envConfig
        }
        finally {
            Remove-Variable raw, config -ErrorAction SilentlyContinue
        }
    }

    if ($Mode -eq "Start" -or ($Mode -eq "Initialize" -and $Target -ne "Main")) {
        Invoke-Stage "PostgreSQL startup" {
            docker compose @composeArgs up -d --no-deps --wait --wait-timeout 180 postgres
            if ($LASTEXITCODE -ne 0) {
                throw "PostgreSQL startup failed."
            }
        }
    }

    Invoke-Stage "Container health" {
        Assert-RuntimeContainerIdentity -TargetConfig $targetConfig -EnvConfig $envConfig
    }

    if ($Mode -eq "Initialize") {
        Invoke-Stage "Atomic initialization" {
            Invoke-ChildScript "initialize-database.ps1" @("-Target", $Target, "-ExpectedState", $ExpectedState)
        }
    }

    Invoke-Stage "Authentication verification" {
        Invoke-DatabaseSql "verify-authentication.sql"
    }

    Invoke-Stage "Role verification" {
        Invoke-DatabaseSql "verify-roles.sql"
    }

    Invoke-Stage "Permission regression" {
        Invoke-ChildScript "test-permissions.ps1" @("-Target", $Target)
    }

    Invoke-Stage "Actual session security" {
        Invoke-ChildScript "test-session.ps1" @("-Target", $Target)
    }

    Invoke-Stage "Cluster isolation" {
        Invoke-ChildScript "test-cluster-isolation.ps1" @("-Target", $Target)
    }

    Write-Host ""
    Write-Host "PASS: Database bootstrap pipeline" -ForegroundColor Green
}
catch {
    Write-Host ""
    Write-Host "FAIL: Database bootstrap pipeline" -ForegroundColor Red
    throw
}
finally {
    if ($envConfig) { $envConfig.Clear() }
    $timer.Stop()

    Write-Host ""
    $results | Format-Table -AutoSize

    Write-Host (
        "Total duration: {0:N2} seconds" -f
        $timer.Elapsed.TotalSeconds
    )

    Pop-Location
}
