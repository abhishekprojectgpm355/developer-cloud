$ErrorActionPreference = "Stop"

Set-StrictMode -Version Latest

$root = (Resolve-Path (Join-Path $PSScriptRoot "../../..")).Path
Set-Location $root

$target = ".env.fresh-compose"
$backup = ".env.fresh-compose.bak"
$temp = ".env.fresh-compose.tmp"

$git = "C:\Program Files\Git\cmd\git.exe"

$keys = @(
    "POSTGRES_PASSWORD"
    "POSTGRES_APP_PASSWORD"
    "POSTGRES_MIGRATOR_PASSWORD"
    "VALKEY_PASSWORD"
)

Write-Host "STAGE: Resource safety"

$containers = @(docker ps -a --format '{{.Names}}')

if ($LASTEXITCODE -ne 0) {
    throw "Container inventory failed."
}

$volumes = @(docker volume ls --format '{{.Name}}')

if ($LASTEXITCODE -ne 0) {
    throw "Volume inventory failed."
}

$projectContainers = @(docker ps -aq --filter "label=com.docker.compose.project=developer-cloud-fresh")

if ($LASTEXITCODE -ne 0) {
    throw "Project inventory failed."
}

if (
    $containers -contains "developer-cloud-fresh-postgres-1" -or
    $volumes -contains "developer-cloud-fresh_postgres_data" -or
    $projectContainers.Count -gt 0
) {
    throw "Fresh resources already exist. Recovery blocked."
}

Write-Host "PASS: No existing fresh deployment"

Write-Host "STAGE: Git protection"

foreach ($path in @($target, $backup, $temp, ".env")) {

    & $git check-ignore --quiet -- $path

    if ($LASTEXITCODE -ne 0) {
        throw "File is not Git ignored: $path"
    }

    $tracked = @(& $git ls-files -- $path)

    if ($LASTEXITCODE -ne 0 -or $tracked.Count -gt 0) {
        throw "Git tracking check failed: $path"
    }
}

if (Test-Path $backup) {
    throw "Backup already exists. Recovery blocked."
}

if (Test-Path $temp) {
    throw "Temporary file already exists. Recovery blocked."
}

Write-Host "PASS: Environment files protected"

Write-Host "STAGE: Main environment validation"

$mainPath = (Resolve-Path ".env").Path

$mainHash = (Get-FileHash $mainPath -Algorithm SHA256).Hash

$source = @(Get-Content -LiteralPath $mainPath)

$mainSecrets = @()

foreach ($key in $keys) {

    $entries = @($source | Where-Object {
        $_.StartsWith("$key=")
    })

    if ($entries.Count -ne 1) {
        throw "Missing or duplicate main credential: $key"
    }

    $value = $entries[0].Substring($key.Length + 1)

    if ($value -cnotmatch '^[a-f0-9]{64}$') {
        throw "Invalid main credential: $key"
    }

    $mainSecrets += $value
}

Write-Host "PASS: Main credential format"

function New-SecurePassword {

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

Write-Host "STAGE: Independent credential generation"

$replacement = @{}
$generatedSecrets = @()

foreach ($key in $keys) {

    do {
        $secret = New-SecurePassword
    } while (
        $mainSecrets -ccontains $secret -or
        $generatedSecrets -ccontains $secret
    )

    $replacement[$key] = $secret
    $generatedSecrets += $secret
}

$newLines = @(
    foreach ($line in $source) {

        if ($line -match '^([A-Z][A-Z0-9_]*)=') {

            $key = $Matches[1]

            if ($replacement.ContainsKey($key)) {
                "$key=$($replacement[$key])"
                continue
            }
        }

        $line
    }
)

Set-Content -LiteralPath $temp -Value $newLines -Encoding ASCII

Write-Host "STAGE: Generated file validation"

$saved = @(Get-Content -LiteralPath $temp)

foreach ($key in $keys) {

    $entries = @($saved | Where-Object {
        $_.StartsWith("$key=")
    })

    if ($entries.Count -ne 1) {
        throw "Generated credential missing: $key"
    }

    $value = $entries[0].Substring($key.Length + 1)

    if (
        $value -cnotmatch '^[a-f0-9]{64}$' -or
        $value -cne $replacement[$key] -or
        $mainSecrets -ccontains $value
    ) {
        throw "Generated credential validation failed: $key"
    }
}

Write-Host "PASS: Four independent test credentials"

Write-Host "STAGE: Safe environment replacement"

if (Test-Path $target) {
    Copy-Item -LiteralPath $target -Destination $backup
    Write-Host "PASS: Previous test environment preserved"
}

Move-Item -LiteralPath $temp -Destination $target -Force

if ((Get-FileHash $mainPath -Algorithm SHA256).Hash -cne $mainHash) {
    throw "Main environment unexpectedly changed."
}

Write-Host "PASS: Main environment unchanged"
Write-Host "PASS: Test environment recovered"

Remove-Variable source, mainSecrets, replacement, generatedSecrets, newLines, saved, secret, value, entries, line

Write-Host "PASS: Credential recovery completed"