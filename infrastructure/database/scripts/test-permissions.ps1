param(
    [ValidateSet("Main", "E2EFresh", "PrismaTest")]
    [string]$Target = "Main"
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "target-config.ps1")

$targetConfig = Assert-StandaloneScriptTarget -Target $Target
$container = $targetConfig.Container

$sqlFile = Join-Path $PSScriptRoot "test-permissions.sql"

if (-not (Test-Path $sqlFile -PathType Leaf)) {
    throw "Permission test SQL file not found."
}

Write-Host "Starting database permission tests..."
Write-Host ""

$sql = Get-Content -LiteralPath $sqlFile -Raw
$res = Invoke-BootstrapPsql -Container $container -Sql $sql

if (-not [string]::IsNullOrWhiteSpace($res.Output)) {
    Write-Host $res.Output
}

if ($res.Code -ne 0) {
    throw "FAIL: Database permission regression tests."
}

Write-Host ""
Write-Host "PASS: Transactional permission regression suite." -ForegroundColor Green
