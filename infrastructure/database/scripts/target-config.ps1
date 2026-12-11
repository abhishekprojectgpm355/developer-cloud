$script:ApprovedPostgresImage = "postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7"

function Get-ApprovedPostgresImage {
    return $script:ApprovedPostgresImage
}

function Assert-ApprovedPostgresImage {
    param([string]$Image)

    if ([string]::IsNullOrWhiteSpace($Image) -or $Image -cne $script:ApprovedPostgresImage) {
        throw "Unapproved PostgreSQL image reference. Expected exact digest-pinned image."
    }
}

function Get-DatabaseTargetConfig {
    param(
        [ValidateSet("Main", "E2EFresh", "PrismaTest")]
        [string]$Target = "Main"
    )

    $root = (Resolve-Path (Join-Path $PSScriptRoot "../../..")).Path

    if ($Target -eq "Main") {
        return @{
            Target = "Main"
            Root = $root
            Project = "developer-cloud"
            Service = "postgres"
            Container = "developer-cloud-postgres-1"
            Volume = "developer-cloud_postgres_data"
            EnvFileName = ".env"
            EnvFile = (Join-Path $root ".env")
            ComposeFiles = @(
                (Join-Path $root "infrastructure/compose/compose.yaml")
            )
            DefaultExpectedState = "Existing"
            ExpectedRestartPolicy = "unless-stopped"
            ExpectedNetwork = "developer-cloud_cloud_internal"
            ExpectedComposeNetwork = "cloud_internal"
            ExpectedPurposeLabel = $null
            ExpectedInitdbArgs = "--auth-host=scram-sha-256 --auth-local=scram-sha-256"
            ExpectedHostPort = "5432"
            RequireIsolatedNetwork = $false
            RequireChecksums = $false
        }
    }

    if ($Target -eq "PrismaTest") {
        return @{
            Target = "PrismaTest"
            Root = $root
            Project = "developer-cloud-prisma-test"
            Service = "postgres"
            Container = "developer-cloud-prisma-test-postgres-1"
            Volume = "developer-cloud-prisma-test_postgres_data"
            EnvFileName = ".env.prisma-test"
            EnvFile = (Join-Path $root ".env.prisma-test")
            ComposeFiles = @(
                (Join-Path $root "infrastructure/compose/compose.yaml"),
                (Join-Path $root "infrastructure/compose/compose.prisma-test.yaml")
            )
            DefaultExpectedState = "Any"
            ExpectedRestartPolicy = "no"
            ExpectedNetwork = "developer-cloud-prisma-test_prisma_test_internal"
            ExpectedComposeNetwork = "prisma_test_internal"
            ExpectedPurposeLabel = "prisma-integration-test"
            ExpectedInitdbArgs = "--auth-host=scram-sha-256 --auth-local=scram-sha-256 --data-checksums"
            ExpectedHostPort = "55432"
            RequireIsolatedNetwork = $false
            RequireChecksums = $true
        }
    }

    return @{
        Target = "E2EFresh"
        Root = $root
        Project = "developer-cloud-e2e-fresh"
        Service = "postgres"
        Container = "developer-cloud-e2e-fresh-postgres-1"
        Volume = "developer-cloud-e2e-fresh_postgres_data"
        EnvFileName = ".env.e2e-fresh"
        EnvFile = (Join-Path $root ".env.e2e-fresh")
        ComposeFiles = @(
            (Join-Path $root "infrastructure/compose/compose.yaml"),
            (Join-Path $root "infrastructure/compose/compose.fresh-test.yaml")
        )
        DefaultExpectedState = "Any"
        ExpectedRestartPolicy = "no"
        ExpectedNetwork = "none"
        ExpectedComposeNetwork = $null
        ExpectedPurposeLabel = "compose-fresh-test"
        ExpectedInitdbArgs = "--auth-host=scram-sha-256 --auth-local=scram-sha-256 --data-checksums"
        ExpectedHostPort = $null
        RequireIsolatedNetwork = $true
        RequireChecksums = $true
    }
}

function Assert-NoProcessOverrides {
    $blockedExact = @(
        "DOCKER_HOST",
        "DOCKER_CONTEXT",
        "DOCKER_TLS_VERIFY",
        "DOCKER_CERT_PATH"
    )

    $processVars = [Environment]::GetEnvironmentVariables("Process")

    foreach ($name in $processVars.Keys) {
        if ($name -imatch '^(COMPOSE_|POSTGRES_|VALKEY_)' -or ($blockedExact -icontains $name)) {
            throw "Unexpected process environment override detected: $name"
        }
    }
}

function Assert-DockerContextAndEndpoint {
    $ctxName = (docker context show 2>$null | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $ctxName -cne "desktop-linux") {
        throw "Unexpected Docker context: $ctxName"
    }

    $endpoint = (docker context inspect $ctxName --format '{{.Endpoints.docker.Host}}' 2>$null | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $endpoint -cne "npipe:////./pipe/dockerDesktopLinuxEngine") {
        throw "Unexpected Docker endpoint: $endpoint"
    }
}

function Read-ValidatedEnvFile {
    param(
        [string]$EnvFilePath
    )

    if (-not (Test-Path -LiteralPath $EnvFilePath -PathType Leaf)) {
        throw "Environment file missing."
    }

    $config = @{}

    foreach ($line in Get-Content -LiteralPath $EnvFilePath) {
        if ($line -match '^\s*(#|$)') {
            continue
        }

        if ($line -cnotmatch '^([A-Z_][A-Z0-9_]*)=(.*)$') {
            throw "Invalid environment entry."
        }

        $key = $Matches[1]
        $value = $Matches[2]

        if ($config.ContainsKey($key)) {
            throw "Duplicate environment variable: $key"
        }

        $config[$key] = $value
    }

    return $config
}

function Invoke-BootstrapPsql {
    param(
        [string]$Container,
        [string]$Sql,
        [switch]$TuplesOnly,
        [switch]$Quiet
    )

    $flags = "-X -w"
    if ($TuplesOnly) { $flags += " -At" }
    if ($Quiet) { $flags += " -q" }
    $flags += " -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud"
    $cmd = "export PGPASSWORD=`$POSTGRES_PASSWORD; exec psql $flags"

    $old = $ErrorActionPreference
    try {
        $ErrorActionPreference = "Continue"
        $rawOut = $Sql | docker exec -i $Container sh -c $cmd 2>&1
        $code = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $old
    }

    $textOut = (@($rawOut | ForEach-Object { $_.ToString() }) -join "`n").Trim()

    return [PSCustomObject]@{
        Code = $code
        Output = $textOut
    }
}

function Assert-ResolvedComposeConfig {
    param(
        [PSCustomObject]$Config,
        [hashtable]$TargetConfig,
        [hashtable]$EnvConfig
    )

    if (-not $Config -or -not $Config.PSObject.Properties['name'] -or $Config.name -cne $TargetConfig.Project) {
        throw "Unexpected Compose project."
    }

    if (-not $Config.PSObject.Properties['services'] -or -not $Config.services.PSObject.Properties['postgres']) {
        throw "Compose postgres service missing."
    }

    $pg = $Config.services.postgres

    if (-not $pg.PSObject.Properties['image']) {
        throw "Compose PostgreSQL image missing."
    }
    Assert-ApprovedPostgresImage -Image $pg.image
    if ($pg.image -cne $EnvConfig["POSTGRES_IMAGE"]) {
        throw "Compose PostgreSQL image does not match environment."
    }

    if (-not $pg.PSObject.Properties['environment']) {
        throw "Compose PostgreSQL environment missing."
    }
    if ($pg.environment.POSTGRES_DB -cne "developer_cloud") {
        throw "Unexpected Compose database name."
    }
    if ($pg.environment.POSTGRES_USER -cne "cloud_bootstrap") {
        throw "Unexpected Compose bootstrap user."
    }
    if ($pg.environment.POSTGRES_PASSWORD -cne $EnvConfig["POSTGRES_PASSWORD"]) {
        throw "Compose bootstrap credential mismatch."
    }
    if (
        -not $pg.environment.PSObject.Properties['POSTGRES_INITDB_ARGS'] -or
        $pg.environment.POSTGRES_INITDB_ARGS -cne $TargetConfig.ExpectedInitdbArgs
    ) {
        throw "Unexpected Compose POSTGRES_INITDB_ARGS."
    }

    $expectedCmd = @("postgres", "-c", "config_file=/etc/postgresql/postgresql.conf")
    if (-not $pg.PSObject.Properties['command'] -or @($pg.command).Count -ne 3) {
        throw "Unexpected Compose PostgreSQL command."
    }
    for ($i = 0; $i -lt 3; $i++) {
        if (@($pg.command)[$i] -cne $expectedCmd[$i]) {
            throw "Unexpected Compose PostgreSQL command argument."
        }
    }

    if ($pg.PSObject.Properties['privileged'] -and $pg.privileged) {
        throw "Compose privileged mode is not allowed."
    }

    if (
        -not $pg.PSObject.Properties['security_opt'] -or
        $pg.security_opt -cnotcontains "no-new-privileges:true"
    ) {
        throw "Compose no-new-privileges security_opt missing."
    }

    foreach ($disallowed in @("cap_add", "devices", "pid", "ipc", "uts", "userns_mode", "sysctls", "extra_hosts")) {
        if ($pg.PSObject.Properties[$disallowed] -and $pg.$disallowed) {
            if ($pg.$disallowed -is [array] -and @($pg.$disallowed).Count -eq 0) { continue }
            throw "Unexpected security-sensitive Compose property: $disallowed"
        }
    }

    if (
        -not $pg.PSObject.Properties['mem_limit'] -or [int64]$pg.mem_limit -ne 1073741824 -or
        -not $pg.PSObject.Properties['cpus'] -or [double]$pg.cpus -ne 1.0 -or
        -not $pg.PSObject.Properties['shm_size'] -or [int64]$pg.shm_size -ne 134217728
    ) {
        throw "Unexpected Compose resource limits."
    }

    if (-not $pg.PSObject.Properties['restart'] -or $pg.restart -cne $TargetConfig.ExpectedRestartPolicy) {
        throw "Unexpected Compose restart policy."
    }

    if (-not $Config.PSObject.Properties['volumes'] -or -not $Config.volumes.PSObject.Properties['postgres_data']) {
        throw "Compose postgres_data volume missing."
    }
    $vol = $Config.volumes.postgres_data
    if ($vol.name -cne $TargetConfig.Volume) {
        throw "Unexpected Compose volume name."
    }
    if ($vol.PSObject.Properties['external'] -and $vol.external) {
        throw "External Compose volume is not allowed."
    }
    if ($vol.PSObject.Properties['driver'] -and $vol.driver -and $vol.driver -cne "local") {
        throw "Unexpected Compose volume driver."
    }

    if (-not $pg.PSObject.Properties['volumes'] -or @($pg.volumes).Count -ne 3) {
        throw "Unexpected Compose mount count."
    }

    $dataMount = @($pg.volumes | Where-Object { $_.target -eq "/var/lib/postgresql/data" })
    if (
        $dataMount.Count -ne 1 -or
        $dataMount[0].type -cne "volume" -or
        $dataMount[0].source -cne "postgres_data" -or
        ($dataMount[0].PSObject.Properties['read_only'] -and $dataMount[0].read_only)
    ) {
        throw "Unexpected Compose data mount."
    }

    $expectedPgConf = (Join-Path $TargetConfig.Root "infrastructure\database\config\postgresql.conf")
    $expectedHbaConf = (Join-Path $TargetConfig.Root "infrastructure\database\config\pg_hba.conf")

    $pgConfMount = @($pg.volumes | Where-Object { $_.target -eq "/etc/postgresql/postgresql.conf" })
    if (
        $pgConfMount.Count -ne 1 -or
        $pgConfMount[0].type -cne "bind" -or
        $pgConfMount[0].source -ine $expectedPgConf -or
        -not ($pgConfMount[0].PSObject.Properties['read_only'] -and $pgConfMount[0].read_only)
    ) {
        throw "Unexpected Compose postgresql.conf mount."
    }

    $hbaConfMount = @($pg.volumes | Where-Object { $_.target -eq "/etc/postgresql/pg_hba.conf" })
    if (
        $hbaConfMount.Count -ne 1 -or
        $hbaConfMount[0].type -cne "bind" -or
        $hbaConfMount[0].source -ine $expectedHbaConf -or
        -not ($hbaConfMount[0].PSObject.Properties['read_only'] -and $hbaConfMount[0].read_only)
    ) {
        throw "Unexpected Compose pg_hba.conf mount."
    }

    if ($TargetConfig.RequireIsolatedNetwork) {
        if (-not $pg.PSObject.Properties['network_mode'] -or $pg.network_mode -cne "none") {
            throw "Isolated target must use network_mode none."
        }
        if ($pg.PSObject.Properties['ports'] -and @($pg.ports | Where-Object { $_ }).Count -ne 0) {
            throw "Isolated target must not publish ports."
        }
        if ($pg.PSObject.Properties['networks'] -and @($pg.networks.PSObject.Properties).Count -ne 0) {
            throw "Isolated target must not attach Compose networks."
        }
    }
    else {
        if ($pg.PSObject.Properties['network_mode'] -and $pg.network_mode) {
            throw "Main target must not override network_mode."
        }
        if (
            -not $pg.PSObject.Properties['networks'] -or
            @($pg.networks.PSObject.Properties).Count -ne 1 -or
            -not $pg.networks.PSObject.Properties[$TargetConfig.ExpectedComposeNetwork]
        ) {
            throw "Unexpected Compose network configuration for Main."
        }
        if (-not $pg.PSObject.Properties['ports']) {
            throw "Target must bind only 127.0.0.1:$($TargetConfig.ExpectedHostPort)."
        }
        $ports = @($pg.ports | Where-Object { $_ })
        if (
            $ports.Count -ne 1 -or
            -not $ports[0].PSObject.Properties['host_ip'] -or
            -not $ports[0].PSObject.Properties['published'] -or
            -not $ports[0].PSObject.Properties['target'] -or
            -not $ports[0].PSObject.Properties['protocol'] -or
            $ports[0].host_ip -cne "127.0.0.1" -or
            [string]$ports[0].published -cne $TargetConfig.ExpectedHostPort -or
            [int]$ports[0].target -ne 5432 -or
            $ports[0].protocol -cne "tcp"
        ) {
            throw "Target must bind only 127.0.0.1:$($TargetConfig.ExpectedHostPort)/tcp."
        }
    }
}

function Assert-RuntimeContainerIdentity {
    param(
        [hashtable]$TargetConfig,
        [hashtable]$EnvConfig
    )

    $raw = docker inspect $TargetConfig.Container
    if ($LASTEXITCODE -ne 0) {
        throw "Container inspection failed."
    }

    $meta = @(($raw | Out-String | ConvertFrom-Json))[0]

    try {
        if (-not ($meta.State.Running -and $meta.State.Health.Status -eq "healthy")) {
            throw "Container not healthy."
        }

        if ($meta.Config.Labels.'com.docker.compose.project' -cne $TargetConfig.Project) {
            throw "Unexpected Compose project."
        }

        if ($meta.Config.Labels.'com.docker.compose.service' -cne $TargetConfig.Service) {
            throw "Unexpected Compose service."
        }

        if ($TargetConfig.ExpectedPurposeLabel) {
            if (
                -not $meta.Config.Labels.PSObject.Properties['developer-cloud.purpose'] -or
                $meta.Config.Labels.'developer-cloud.purpose' -cne $TargetConfig.ExpectedPurposeLabel
            ) {
                throw "Unexpected purpose label."
            }
        }

        Assert-ApprovedPostgresImage -Image $meta.Config.Image
        if ($meta.Config.Image -cne $EnvConfig["POSTGRES_IMAGE"]) {
            throw "Unexpected image."
        }

        if ($meta.HostConfig.Privileged) {
            throw "Privileged container is not allowed."
        }

        if ($meta.HostConfig.SecurityOpt -cnotcontains "no-new-privileges:true") {
            throw "Missing no-new-privileges security option."
        }

        if ($meta.HostConfig.RestartPolicy.Name -cne $TargetConfig.ExpectedRestartPolicy) {
            throw "Unexpected restart policy."
        }

        if (
            $meta.HostConfig.Memory -ne 1073741824 -or
            $meta.HostConfig.NanoCpus -ne 1000000000 -or
            $meta.HostConfig.ShmSize -ne 134217728
        ) {
            throw "Unexpected container resource limits."
        }

        $mounts = @($meta.Mounts)
        if ($mounts.Count -ne 3) {
            throw "Unexpected mount count ($($mounts.Count))."
        }

        $dataMount = @($mounts | Where-Object { $_.Destination -eq "/var/lib/postgresql/data" })
        if (
            $dataMount.Count -ne 1 -or
            $dataMount[0].Type -ne "volume" -or
            $dataMount[0].Driver -cne "local" -or
            $dataMount[0].Name -cne $TargetConfig.Volume -or
            -not $dataMount[0].RW
        ) {
            throw "Unexpected data volume."
        }

        $expectedPgConf = (Join-Path $TargetConfig.Root "infrastructure\database\config\postgresql.conf")
        $expectedHbaConf = (Join-Path $TargetConfig.Root "infrastructure\database\config\pg_hba.conf")
        $drive = $TargetConfig.Root.Substring(0, 1).ToLowerInvariant()
        $rest = $TargetConfig.Root.Substring(2) -replace '\\', '/'
        $wslRoot = "/run/desktop/mnt/host/$drive$rest"
        $expectedPgConfWsl = "$wslRoot/infrastructure/database/config/postgresql.conf"
        $expectedHbaConfWsl = "$wslRoot/infrastructure/database/config/pg_hba.conf"

        $pgConfMount = @($mounts | Where-Object { $_.Destination -eq "/etc/postgresql/postgresql.conf" })
        if (
            $pgConfMount.Count -ne 1 -or
            $pgConfMount[0].Type -ne "bind" -or
            $pgConfMount[0].RW -or
            ($pgConfMount[0].Source -ine $expectedPgConf -and $pgConfMount[0].Source -cne $expectedPgConfWsl)
        ) {
            throw "Unexpected postgresql.conf mount."
        }

        $hbaConfMount = @($mounts | Where-Object { $_.Destination -eq "/etc/postgresql/pg_hba.conf" })
        if (
            $hbaConfMount.Count -ne 1 -or
            $hbaConfMount[0].Type -ne "bind" -or
            $hbaConfMount[0].RW -or
            ($hbaConfMount[0].Source -ine $expectedHbaConf -and $hbaConfMount[0].Source -cne $expectedHbaConfWsl)
        ) {
            throw "Unexpected pg_hba.conf mount."
        }

        if ($meta.Config.Env -cnotcontains ("POSTGRES_PASSWORD=" + $EnvConfig["POSTGRES_PASSWORD"])) {
            throw "Bootstrap credential configuration mismatch."
        }

        $bindings = @($meta.HostConfig.PortBindings.PSObject.Properties | Where-Object { $_.Value })
        $networks = @($meta.NetworkSettings.Networks.PSObject.Properties.Name)

        if ($TargetConfig.RequireIsolatedNetwork) {
            if ($meta.HostConfig.NetworkMode -cne "none") {
                throw "Unexpected network mode."
            }

            if ($networks.Count -ne 1 -or $networks[0] -cne "none") {
                throw "Unexpected attached networks."
            }

            if ($bindings.Count -ne 0) {
                throw "Published ports detected on isolated target."
            }
        }
        else {
            if ($networks.Count -ne 1 -or $networks[0] -cne $TargetConfig.ExpectedNetwork) {
                throw "Unexpected attached networks."
            }

            if ($bindings.Count -ne 1 -or $bindings[0].Name -cne "5432/tcp") {
                throw "Unexpected port bindings."
            }

            $portEntries = @($bindings[0].Value)
            if (
                $portEntries.Count -ne 1 -or
                $portEntries[0].HostIp -cne "127.0.0.1" -or
                $portEntries[0].HostPort -cne $TargetConfig.ExpectedHostPort
            ) {
                throw "Unexpected host port binding."
            }
        }

        $durabilitySql = @"
SELECT
    current_setting('fsync'),
    current_setting('synchronous_commit'),
    current_setting('full_page_writes'),
    current_setting('password_encryption'),
    current_setting('idle_in_transaction_session_timeout'),
    current_setting('data_checksums');
"@
        $dur = Invoke-BootstrapPsql -Container $TargetConfig.Container -Sql $durabilitySql -TuplesOnly
        if ($dur.Code -ne 0) {
            throw "Runtime PostgreSQL settings probe failed."
        }

        $parts = $dur.Output -split '\|'
        if (
            $parts.Count -ne 6 -or
            $parts[0] -cne "on" -or
            $parts[1] -cne "on" -or
            $parts[2] -cne "on" -or
            $parts[3] -cne "scram-sha-256" -or
            ($parts[4] -cne "1min" -and $parts[4] -cne "60s")
        ) {
            throw "Unexpected PostgreSQL durability or security settings."
        }

        if ($TargetConfig.RequireChecksums -and $parts[5] -cne "on") {
            throw "Expected data_checksums = on for isolated target."
        }
    }
    finally {
        Remove-Variable raw, meta, mounts -ErrorAction SilentlyContinue
    }
}

function Assert-StandaloneScriptTarget {
    param(
        [ValidateSet("Main", "E2EFresh", "PrismaTest")]
        [string]$Target = "Main"
    )

    Assert-NoProcessOverrides
    Assert-DockerContextAndEndpoint

    $tc = Get-DatabaseTargetConfig -Target $Target
    $envCfg = Read-ValidatedEnvFile -EnvFilePath $tc.EnvFile
    try {
        Assert-RuntimeContainerIdentity -TargetConfig $tc -EnvConfig $envCfg
    }
    finally {
        $envCfg.Clear()
    }

    return $tc
}
