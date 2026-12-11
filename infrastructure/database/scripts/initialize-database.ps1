param(
    [ValidateSet("Main", "E2EFresh", "PrismaTest")]
    [string]$Target = "Main",
    [ValidateSet("", "Existing", "Fresh", "Any")]
    [string]$ExpectedState = ""
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

. (Join-Path $PSScriptRoot 'target-config.ps1')

$targetConfig = Get-DatabaseTargetConfig -Target $Target
if ([string]::IsNullOrEmpty($ExpectedState)) {
    $ExpectedState = $targetConfig.DefaultExpectedState
}
if ($Target -eq 'Main' -and $ExpectedState -ne 'Existing') {
    throw 'Main target requires ExpectedState = Existing.'
}

$container = $targetConfig.Container
$sqlFile = Join-Path $PSScriptRoot 'initialize-database.sql'

function Assert-Condition {
    param([bool]$Condition, [string]$Message)
    if (-not $Condition) { throw $Message }
}

$config = @{}
try {
    Assert-NoProcessOverrides
    Assert-DockerContextAndEndpoint

    & powershell.exe -NoProfile -File (Join-Path $PSScriptRoot 'validate-env.ps1') -Target $Target
    Assert-Condition ($LASTEXITCODE -eq 0) 'Environment validation failed.'

    $config = Read-ValidatedEnvFile -EnvFilePath $targetConfig.EnvFile

    foreach ($key in @('POSTGRES_PASSWORD','POSTGRES_APP_PASSWORD','POSTGRES_MIGRATOR_PASSWORD')) {
        Assert-Condition ($config[$key] -cmatch '^[a-f0-9]{64}$') 'Invalid database secret.'
    }
    Assert-Condition (@(@('POSTGRES_PASSWORD','POSTGRES_APP_PASSWORD','POSTGRES_MIGRATOR_PASSWORD') | ForEach-Object { $config[$_] } | Sort-Object -Unique).Count -eq 3) 'Credentials must be independent.'

    Assert-RuntimeContainerIdentity -TargetConfig $targetConfig -EnvConfig $config
    Write-Host "PASS: Database target verified ($Target)"

    $probe = Invoke-BootstrapPsql -Container $container -Sql "SELECT current_database() || ':' || session_user || ':' || current_user;" -TuplesOnly
    Assert-Condition ($probe.Code -eq 0 -and $probe.Output -ceq 'developer_cloud:cloud_bootstrap:cloud_bootstrap') 'Authenticated identity verification failed.'
    Write-Host 'PASS: Authenticated bootstrap identity'

    $sql = Get-Content -LiteralPath $sqlFile -Raw
    Assert-Condition (-not [string]::IsNullOrWhiteSpace($sql)) 'Initialization SQL missing.'

    $stateToken = $ExpectedState.ToUpperInvariant()
    $header = @(
        "\set expected_state '$stateToken'"
        "\set app_password '$($config['POSTGRES_APP_PASSWORD'])'"
        "\set migrator_password '$($config['POSTGRES_MIGRATOR_PASSWORD'])'"
    ) -join "`n"

    $result = Invoke-BootstrapPsql -Container $container -Sql ($header + "`n" + $sql) -TuplesOnly
    if ($result.Code -ne 0) {
        if ($result.Output -match 'Expected EXISTING database state, found FRESH') { throw 'Expected EXISTING database state, found FRESH.' }
        if ($result.Output -match 'Expected FRESH database state, found EXISTING') { throw 'Expected FRESH database state, found EXISTING.' }
        if ($result.Output -match 'Partial or inconsistent initialization detected') { throw 'Partial initialization rejected.' }
        if ($result.Output -match 'canceling statement due to lock timeout') { throw 'Initialization lock timeout.' }
        throw 'Atomic initialization failed. Raw SQL output withheld.'
    }

    $fresh = $result.Output -match '(?m)^INIT_STATE: FRESH\s*$'
    $existing = $result.Output -match '(?m)^INIT_STATE: EXISTING\s*$'
    Assert-Condition ($fresh -xor $existing) 'Unexpected initialization state.'
    Assert-Condition ($result.Output -match '(?m)^PASS: Initialization transaction completed\s*$') 'Transaction completion marker missing.'

    if ($fresh) { Write-Host 'INIT_STATE: FRESH' } else { Write-Host 'INIT_STATE: EXISTING' }
    Write-Host 'PASS: Atomic initialization transaction completed'
    Write-Host 'NOTICE: Full bootstrap security verification still required.'
} finally {
    if ($config) { $config.Clear() }
    Remove-Variable header,result,probe,sql -ErrorAction SilentlyContinue
}
