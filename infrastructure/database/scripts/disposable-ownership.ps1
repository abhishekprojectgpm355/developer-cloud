Set-StrictMode -Version Latest

function Assert-NotMainResource {
    param(
        [string]$Target,
        [string]$ContainerName,
        [string]$VolumeName,
        [string]$NetworkName,
        [string]$EnvFilePath
    )

    if ($Target -ieq 'Main') {
        throw 'Refusing disposable ownership operation on Main target.'
    }
    if ($ContainerName -ieq 'developer-cloud-postgres-1') {
        throw 'Refusing operation on Main container.'
    }
    if ($VolumeName -ieq 'developer-cloud_postgres_data') {
        throw 'Refusing operation on Main volume.'
    }
    if ($NetworkName -ieq 'developer-cloud_cloud_internal') {
        throw 'Refusing operation on Main network.'
    }
    if (-not [string]::IsNullOrWhiteSpace($EnvFilePath) -and ([System.IO.Path]::GetFileName($EnvFilePath) -ieq '.env')) {
        throw 'Refusing operation on Main .env file.'
    }
}

function Assert-SafeLiteralFilePath {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [string]$Label = 'File'
    )

    if ([string]::IsNullOrWhiteSpace($FilePath)) {
        throw "$Label path is empty."
    }
    if ($FilePath.StartsWith('\\') -or $FilePath.Contains('..')) {
        throw "Unsafe $Label path (UNC or traversal): $FilePath"
    }
    $withoutDrive = if ($FilePath -match '^[A-Za-z]:[\\/]') { $FilePath.Substring(2) } else { $FilePath }
    if ($withoutDrive.Contains(':')) {
        throw "Unsafe $Label path (alternate data stream): $FilePath"
    }
    if (Test-Path -LiteralPath $FilePath) {
        $item = Get-Item -LiteralPath $FilePath -Force
        if (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
            throw "$Label must not be a symlink, junction, or reparse point: $FilePath"
        }
        $parent = Split-Path -Parent $FilePath
        if ($parent -and (Test-Path -LiteralPath $parent)) {
            $pItem = Get-Item -LiteralPath $parent -Force
            if (($pItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
                throw "$Label parent directory must not be a reparse point: $parent"
            }
        }
    }
}

function Assert-EnvFileNotReparsePoint {
    param([string]$EnvFilePath)
    if ([string]::IsNullOrWhiteSpace($EnvFilePath)) { return }
    Assert-SafeLiteralFilePath -FilePath $EnvFilePath -Label 'Env file'
}

function New-DisposableOwnershipManifest {
    param(
        [Parameter(Mandatory = $true)][ValidateSet('PrismaTest', 'E2EFresh')][string]$Target,
        [Parameter(Mandatory = $true)][string]$RunId,
        [Parameter(Mandatory = $true)][string]$ProjectName,
        [string]$ServiceName = 'postgres',
        [Parameter(Mandatory = $true)][string]$ContainerName,
        [Parameter(Mandatory = $true)][string]$ContainerId,
        [Parameter(Mandatory = $true)][string]$VolumeName,
        [string]$VolumeDriver = 'local',
        [Parameter(Mandatory = $true)][string]$NetworkName,
        [string]$ExpectedPurpose = 'prisma-integration-test',
        [Parameter(Mandatory = $true)][string]$EnvFilePath,
        [string]$EnvFileSha256,
        [Parameter(Mandatory = $true)][string]$ManifestPath
    )

    Assert-NotMainResource -Target $Target -ContainerName $ContainerName -VolumeName $VolumeName -NetworkName $NetworkName -EnvFilePath $EnvFilePath
    Assert-SafeLiteralFilePath -FilePath $EnvFilePath -Label 'Env file'
    Assert-SafeLiteralFilePath -FilePath $ManifestPath -Label 'Manifest'

    if ([string]::IsNullOrWhiteSpace($EnvFileSha256) -and (Test-Path -LiteralPath $EnvFilePath -PathType Leaf)) {
        $EnvFileSha256 = (Get-FileHash -LiteralPath $EnvFilePath -Algorithm SHA256).Hash
    }

    $manifest = [ordered]@{
        Target          = $Target
        RunId           = $RunId
        ProjectName     = $ProjectName
        ServiceName     = $ServiceName
        ContainerName   = $ContainerName
        ContainerId     = $ContainerId
        VolumeName      = $VolumeName
        VolumeDriver    = $VolumeDriver
        NetworkName     = $NetworkName
        ExpectedPurpose = $ExpectedPurpose
        EnvFilePath     = $EnvFilePath
        EnvFileSha256   = $EnvFileSha256
        CreatedAtUtc    = (Get-Date).ToUniversalTime().ToString('o')
    }

    $dir = Split-Path -Parent $ManifestPath
    if (-not (Test-Path -LiteralPath $dir)) {
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
    }

    $manifest | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $ManifestPath -Encoding UTF8
    return $manifest
}

function Assert-ManifestStructure {
    param([Parameter(Mandatory = $true)]$Manifest)

    foreach ($req in @('Target', 'RunId', 'ProjectName', 'ContainerName', 'ContainerId', 'VolumeName', 'NetworkName', 'EnvFilePath')) {
        $val = $Manifest.$req
        if ([string]::IsNullOrWhiteSpace($val)) {
            throw "Ownership manifest missing required field: $req"
        }
    }

    Assert-NotMainResource `
        -Target $Manifest.Target `
        -ContainerName $Manifest.ContainerName `
        -VolumeName $Manifest.VolumeName `
        -NetworkName $Manifest.NetworkName `
        -EnvFilePath $Manifest.EnvFilePath

    Assert-SafeLiteralFilePath -FilePath $Manifest.EnvFilePath -Label 'Env file'
}

function Assert-DisposableOwnershipMetadata {
    param(
        [Parameter(Mandatory = $true)]$Manifest,
        [Parameter(Mandatory = $true)]$Observed
    )

    Assert-ManifestStructure -Manifest $Manifest

    if ($Observed.ContainerPresent) {
        if ($Observed.ContainerId -cne $Manifest.ContainerId) {
            throw "Container ID mismatch: expected $($Manifest.ContainerId), got $($Observed.ContainerId)"
        }
        $cLabels = $Observed.ContainerLabels
        if (-not $cLabels -or $cLabels['com.docker.compose.project'] -cne $Manifest.ProjectName) {
            throw 'Container missing expected Compose project label.'
        }
        if ($Manifest.PSObject.Properties['ServiceName'] -and $Manifest.ServiceName -and $cLabels['com.docker.compose.service'] -cne $Manifest.ServiceName) {
            throw 'Container missing expected Compose service label.'
        }
        if ($Manifest.ExpectedPurpose -and $cLabels['developer-cloud.purpose'] -cne $Manifest.ExpectedPurpose) {
            throw 'Container missing expected developer-cloud.purpose label.'
        }
        if ($cLabels.ContainsKey('developer-cloud.run-id') -and $cLabels['developer-cloud.run-id'] -cne $Manifest.RunId) {
            throw 'Container run-id label mismatch.'
        }
        if ($Observed.ContainsKey('RequireRunIdLabel') -and $Observed.RequireRunIdLabel -and -not $cLabels.ContainsKey('developer-cloud.run-id')) {
            throw 'Container missing required developer-cloud.run-id label.'
        }
    }

    if ($Observed.VolumePresent) {
        $vLabels = $Observed.VolumeLabels
        if (-not $vLabels -or $vLabels['com.docker.compose.project'] -cne $Manifest.ProjectName) {
            throw 'Volume missing expected Compose project label.'
        }
        if ($Manifest.ExpectedPurpose -and $vLabels['developer-cloud.purpose'] -cne $Manifest.ExpectedPurpose) {
            throw 'Volume missing expected developer-cloud.purpose label.'
        }
        if ($Manifest.PSObject.Properties['VolumeDriver'] -and $Manifest.VolumeDriver -and $Observed.VolumeDriver -and ($Observed.VolumeDriver -cne $Manifest.VolumeDriver)) {
            throw "Volume driver mismatch: expected $($Manifest.VolumeDriver), got $($Observed.VolumeDriver)"
        }
        if ($vLabels.ContainsKey('developer-cloud.run-id') -and $vLabels['developer-cloud.run-id'] -cne $Manifest.RunId) {
            throw 'Volume run-id label mismatch.'
        }
        foreach ($consumer in @($Observed.VolumeConsumers)) {
            if (-not [string]::IsNullOrWhiteSpace($consumer) -and $consumer -cne $Manifest.ContainerId -and $consumer -cne $Manifest.ContainerName -and -not $Manifest.ContainerId.StartsWith($consumer)) {
                throw "Unexpected volume consumer detected: $consumer"
            }
        }
    }

    if ($Observed.NetworkPresent -and $Manifest.NetworkName -cne 'none') {
        $nLabels = $Observed.NetworkLabels
        if (-not $nLabels -or $nLabels['com.docker.compose.project'] -cne $Manifest.ProjectName) {
            throw 'Network missing expected Compose project label.'
        }
        if ($nLabels.ContainsKey('developer-cloud.run-id') -and $nLabels['developer-cloud.run-id'] -cne $Manifest.RunId) {
            throw 'Network run-id label mismatch.'
        }
        foreach ($attached in @($Observed.NetworkAttachedContainers)) {
            if (-not [string]::IsNullOrWhiteSpace($attached) -and $attached -cne $Manifest.ContainerId -and $attached -cne $Manifest.ContainerName -and -not $Manifest.ContainerId.StartsWith($attached)) {
                throw "Unexpected container attached to disposable network: $attached"
            }
        }
    }

    if ($Manifest.PSObject.Properties['EnvFileSha256'] -and -not [string]::IsNullOrWhiteSpace($Manifest.EnvFileSha256) -and (Test-Path -LiteralPath $Manifest.EnvFilePath -PathType Leaf)) {
        $actualHash = (Get-FileHash -LiteralPath $Manifest.EnvFilePath -Algorithm SHA256).Hash
        if ($actualHash -cne $Manifest.EnvFileSha256) {
            throw 'Environment file SHA-256 fingerprint mismatch.'
        }
    }
}

function Invoke-DefaultDockerCli {
    param([string[]]$DockerArgs)
    $prev = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $out = (& docker @DockerArgs 2>&1 | Out-String).Trim()
        $code = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $prev
    }
    return [PSCustomObject]@{ Code = $code; Output = $out }
}

function Test-DockerNotFoundOutput {
    param([string]$Output)
    return ($Output -imatch 'No such (object|container|volume|network)|not found')
}

function Get-DockerObservedMetadata {
    param(
        [Parameter(Mandatory = $true)]$Manifest,
        [scriptblock]$DockerRunner = ${function:Invoke-DefaultDockerCli}
    )

    $ctxRes = & $DockerRunner @('context', 'show')
    if ($ctxRes.Code -ne 0 -or $ctxRes.Output -cne 'desktop-linux') {
        throw "Docker context mismatch or unavailable: $($ctxRes.Output)"
    }
    $epRes = & $DockerRunner @('context', 'inspect', 'desktop-linux', '--format', '{{.Endpoints.docker.Host}}')
    if ($epRes.Code -ne 0 -or $epRes.Output -cne 'npipe:////./pipe/dockerDesktopLinuxEngine') {
        throw "Docker endpoint mismatch or unavailable: $($epRes.Output)"
    }

    $observed = @{
        ContainerPresent          = $false
        ContainerId               = $null
        ContainerLabels           = @{}
        VolumePresent             = $false
        VolumeDriver              = $null
        VolumeLabels              = @{}
        VolumeConsumers           = @()
        NetworkPresent            = $false
        NetworkLabels             = @{}
        NetworkAttachedContainers = @()
        RequireRunIdLabel         = $false
    }

    $cRes = & $DockerRunner @('inspect', $Manifest.ContainerId)
    if ($cRes.Code -eq 0) {
        try {
            $cArr = @($cRes.Output | ConvertFrom-Json)
            if ($cArr.Count -lt 1 -or [string]::IsNullOrWhiteSpace($cArr[0].Id)) { throw 'Empty container JSON.' }
            $cObj = $cArr[0]
        } catch {
            throw "Malformed Docker container inspect JSON: $($_.Exception.Message)"
        }
        $observed.ContainerPresent = $true
        $observed.ContainerId = $cObj.Id
        if ($cObj.Config -and $cObj.Config.Labels) {
            foreach ($prop in $cObj.Config.Labels.PSObject.Properties) {
                $observed.ContainerLabels[$prop.Name] = [string]$prop.Value
            }
        }
    } elseif (-not (Test-DockerNotFoundOutput $cRes.Output)) {
        throw "Docker container inspect failed ($($cRes.Code)): $($cRes.Output)"
    }

    $vRes = & $DockerRunner @('volume', 'inspect', $Manifest.VolumeName)
    if ($vRes.Code -eq 0) {
        try {
            $vArr = @($vRes.Output | ConvertFrom-Json)
            if ($vArr.Count -lt 1 -or [string]::IsNullOrWhiteSpace($vArr[0].Name)) { throw 'Empty volume JSON.' }
            $vObj = $vArr[0]
        } catch {
            throw "Malformed Docker volume inspect JSON: $($_.Exception.Message)"
        }
        $observed.VolumePresent = $true
        $observed.VolumeDriver = $vObj.Driver
        if ($vObj.Labels) {
            foreach ($prop in $vObj.Labels.PSObject.Properties) {
                $observed.VolumeLabels[$prop.Name] = [string]$prop.Value
            }
        }
        $consRes = & $DockerRunner @('ps', '-a', '--filter', "volume=$($Manifest.VolumeName)", '--format', '{{.ID}}')
        if ($consRes.Code -ne 0) {
            throw "Docker volume consumer enumeration failed ($($consRes.Code)): $($consRes.Output)"
        }
        $observed.VolumeConsumers = @($consRes.Output -split "`r?`n" | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
    } elseif (-not (Test-DockerNotFoundOutput $vRes.Output)) {
        throw "Docker volume inspect failed ($($vRes.Code)): $($vRes.Output)"
    }

    if ($Manifest.NetworkName -cne 'none') {
        $nRes = & $DockerRunner @('network', 'inspect', $Manifest.NetworkName)
        if ($nRes.Code -eq 0) {
            try {
                $nArr = @($nRes.Output | ConvertFrom-Json)
                if ($nArr.Count -lt 1 -or [string]::IsNullOrWhiteSpace($nArr[0].Name)) { throw 'Empty network JSON.' }
                $nObj = $nArr[0]
            } catch {
                throw "Malformed Docker network inspect JSON: $($_.Exception.Message)"
            }
            $observed.NetworkPresent = $true
            if ($nObj.Labels) {
                foreach ($prop in $nObj.Labels.PSObject.Properties) {
                    $observed.NetworkLabels[$prop.Name] = [string]$prop.Value
                }
            }
            if ($nObj.Containers) {
                $observed.NetworkAttachedContainers = @($nObj.Containers.PSObject.Properties | ForEach-Object { $_.Name })
            }
        } elseif (-not (Test-DockerNotFoundOutput $nRes.Output)) {
            throw "Docker network inspect failed ($($nRes.Code)): $($nRes.Output)"
        }
    }

    return $observed
}

function Remove-OwnedDisposableResources {
    param(
        [Parameter(Mandatory = $true)][string]$ManifestPath,
        [scriptblock]$DockerRunner = ${function:Invoke-DefaultDockerCli},
        [switch]$SkipFileDeletion
    )

    Assert-SafeLiteralFilePath -FilePath $ManifestPath -Label 'Manifest'
    if (-not (Test-Path -LiteralPath $ManifestPath -PathType Leaf)) {
        throw "Ownership manifest not found: $ManifestPath"
    }

    $manifest = Get-Content -LiteralPath $ManifestPath -Raw | ConvertFrom-Json
    Assert-ManifestStructure -Manifest $manifest

    $observed = Get-DockerObservedMetadata -Manifest $manifest -DockerRunner $DockerRunner
    Assert-DisposableOwnershipMetadata -Manifest $manifest -Observed $observed

    if ($observed.ContainerPresent) {
        $stopRes = & $DockerRunner @('stop', $manifest.ContainerId)
        if ($stopRes.Code -ne 0) {
            throw "Failed to stop owned container $($manifest.ContainerId): $($stopRes.Output)"
        }

        $recheck = Get-DockerObservedMetadata -Manifest $manifest -DockerRunner $DockerRunner
        Assert-DisposableOwnershipMetadata -Manifest $manifest -Observed $recheck

        $rmRes = & $DockerRunner @('rm', $manifest.ContainerId)
        if ($rmRes.Code -ne 0) {
            throw "Failed to remove owned container $($manifest.ContainerId): $($rmRes.Output)"
        }
    }

    if ($observed.VolumePresent) {
        $consRes2 = & $DockerRunner @('ps', '-a', '--filter', "volume=$($manifest.VolumeName)", '--format', '{{.ID}}')
        if ($consRes2.Code -ne 0) {
            throw "Failed to re-enumerate volume consumers before volume removal: $($consRes2.Output)"
        }
        $remConsumers = @($consRes2.Output -split "`r?`n" | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
        if ($remConsumers.Count -gt 0) {
            throw "Refusing volume removal; active consumers remain: $($remConsumers -join ',')"
        }

        $vRmRes = & $DockerRunner @('volume', 'rm', $manifest.VolumeName)
        if ($vRmRes.Code -ne 0) {
            throw "Failed to remove owned volume $($manifest.VolumeName): $($vRmRes.Output)"
        }
    }

    if ($observed.NetworkPresent -and $manifest.NetworkName -cne 'none') {
        $nCheck2 = & $DockerRunner @('network', 'inspect', $manifest.NetworkName)
        if ($nCheck2.Code -eq 0) {
            $nObj2 = (@($nCheck2.Output | ConvertFrom-Json))[0]
            if ($nObj2.Containers -and @($nObj2.Containers.PSObject.Properties).Count -gt 0) {
                throw "Refusing network removal; attached containers remain on $($manifest.NetworkName)."
            }
        } elseif (-not (Test-DockerNotFoundOutput $nCheck2.Output)) {
            throw "Failed to re-inspect network before removal: $($nCheck2.Output)"
        }

        $nRmRes = & $DockerRunner @('network', 'rm', $manifest.NetworkName)
        if ($nRmRes.Code -ne 0) {
            throw "Failed to remove owned network $($manifest.NetworkName): $($nRmRes.Output)"
        }
    }

    if (-not $SkipFileDeletion) {
        if (-not [string]::IsNullOrWhiteSpace($manifest.EnvFilePath) -and (Test-Path -LiteralPath $manifest.EnvFilePath)) {
            Assert-SafeLiteralFilePath -FilePath $manifest.EnvFilePath -Label 'Env file'
            Remove-Item -LiteralPath $manifest.EnvFilePath -Force
        }
        Remove-Item -LiteralPath $ManifestPath -Force
    }
}
