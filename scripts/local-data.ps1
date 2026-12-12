function Initialize-LocalData([string]$Root) {
  $configured = $env:DEVCLOUD_DATA_ROOT
  if (!$configured) {
    $line = Get-Content -LiteralPath (Join-Path $Root '.env') | Where-Object { $_ -match '^DEVCLOUD_DATA_ROOT=.+$' } | Select-Object -Last 1
    if ($line) { $configured = ($line -split '=', 2)[1].Trim().Trim('"').Trim("'") }
  }
  if (!$configured) { $configured = Join-Path (Split-Path -Parent $Root) 'developer-cloud-data' }
  if (![IO.Path]::IsPathRooted($configured)) { throw 'DEVCLOUD_DATA_ROOT must be an absolute path.' }
  $dataRoot = [IO.Path]::GetFullPath($configured).TrimEnd([char[]]@('\','/'))
  $comparison = [StringComparison]::OrdinalIgnoreCase
  if ($dataRoot.Equals($Root, $comparison) -or $dataRoot.StartsWith("$Root\", $comparison)) {
    throw 'DEVCLOUD_DATA_ROOT must be outside the Developer Cloud checkout.'
  }
  $env:DEVCLOUD_DATA_ROOT = $dataRoot
  return $dataRoot
}

function Initialize-HostingFiles([string]$Root, [string]$DataRoot) {
  $directories = @('static-hosting/published','static-hosting/caddy-config/sites',
    'static-hosting/dns','container-hosting/traefik-dynamic','db-backups','git-repos','logs')
  foreach ($directory in $directories) {
    New-Item -ItemType Directory -Path (Join-Path $DataRoot $directory) -Force | Out-Null
  }
  $dns = Join-Path $DataRoot 'static-hosting/dns/db.devcloud.test'
  if (!(Test-Path -LiteralPath $dns)) {
    Copy-Item -LiteralPath (Join-Path $Root 'infrastructure/static-hosting/db.devcloud.test') -Destination $dns
  }
  $reload = Join-Path $DataRoot 'static-hosting/caddy-config/reload.seq'
  if (!(Test-Path -LiteralPath $reload)) { Set-Content -LiteralPath $reload -Value '0' -Encoding ascii }
}
