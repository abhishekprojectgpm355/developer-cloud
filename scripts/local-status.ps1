param([string]$ProjectName = 'developer-cloud')

$ErrorActionPreference = 'Continue'
$Root = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $Root '.env'

Write-Host '=== Docker Infrastructure ==='
docker compose -p $ProjectName --env-file $EnvFile -f (Join-Path $Root 'infrastructure\compose\compose.yaml') ps --format 'table {{.Name}}\t{{.State}}\t{{.Status}}'

Write-Host ''
Write-Host '=== Local TCP Ports ==='
$Ports = @(
  @{ Name = 'Web (Next.js)';       Port = 3000 },
  @{ Name = 'API (NestJS)';        Port = 4000 },
  @{ Name = 'Runtime Agent';       Port = 4010 },
  @{ Name = 'Build Agent';         Port = 4020 },
  @{ Name = 'OCI Registry';        Port = 5000 },
  @{ Name = 'Platform Postgres';   Port = 5432 },
  @{ Name = 'Customer Postgres';   Port = 5433 },
  @{ Name = 'Valkey';              Port = 6379 },
  @{ Name = 'Keycloak';            Port = 8080 },
  @{ Name = 'Caddy (Sites HTTP)';  Port = 8088 },
  @{ Name = 'Traefik (Apps HTTP)'; Port = 8090 },
  @{ Name = 'SeaweedFS S3';        Port = 8333 },
  @{ Name = 'CoreDNS (UDP/TCP)';   Port = 15353 }
)

foreach ($p in $Ports) {
  $open = $false
  try {
    $client = New-Object System.Net.Sockets.TcpClient
    $iar = $client.BeginConnect('127.0.0.1', $p.Port, $null, $null)
    $open = $iar.AsyncWaitHandle.WaitOne(400, $false)
    if ($open) { $client.EndConnect($iar) }
    $client.Close()
  } catch {}
  $state = if ($open) { 'LISTENING' } else { 'DOWN' }
  Write-Host ("  {0,-22} {1,-6} {2}" -f $p.Name, $p.Port, $state)
}

Write-Host ''
Write-Host '=== HTTP Health Checks ==='
foreach ($url in @(
  'http://127.0.0.1:4000/api/v1/health/live',
  'http://127.0.0.1:4000/api/v1/health/ready',
  'http://127.0.0.1:4000/api/v1/beta/status',
  'http://127.0.0.1:3000/'
)) {
  try {
    $res = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 5
    Write-Host "  $url -> HTTP $($res.StatusCode)"
  } catch {
    Write-Host "  $url -> ERROR ($($_.Exception.Message))"
  }
}
