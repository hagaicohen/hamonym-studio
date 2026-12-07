param(
    [ValidateSet('Start', 'Stop', 'Status')]
    [string]$Action = 'Start',
    [int]$TimeoutSeconds = 240,
    [switch]$EnableLocalPortalPublication
)
$ErrorActionPreference = 'Stop'
$checkout = Split-Path -Parent $PSScriptRoot
$runtime = Join-Path $checkout 'dist'
$statePath = Join-Path $runtime 'acceptance-processes.json'
$state = if (Test-Path -LiteralPath $statePath) {
    Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
}
function Get-OwnedProcess($entry) {
    $process = Get-Process -Id $entry.id -ErrorAction SilentlyContinue
    if ($process -and $process.ProcessName -eq 'node' -and
        $process.StartTime.ToUniversalTime().Ticks.ToString() -eq $entry.started) {
        return $process
    }
}
function Get-HealthCode([string]$url) {
    & curl.exe --silent --max-time 3 --output NUL --write-out '%{http_code}' $url
}
if ($Action -eq 'Stop') {
    foreach ($entry in $state) {
        $process = Get-OwnedProcess $entry
        if ($process) { Stop-Process -InputObject $process }
    }
    if (Test-Path -LiteralPath $statePath) { Remove-Item -LiteralPath $statePath }
    return
}
if ($Action -eq 'Status') {
    foreach ($entry in $state) {
        [pscustomobject]@{
            service = $entry.service
            processId = $entry.id
            running = $null -ne (Get-OwnedProcess $entry)
            commit = $entry.commit
        }
    }
    Write-Output "Angular HTTP: $(Get-HealthCode 'http://127.0.0.1:4200/')"
    Write-Output "Catalogue HTTP: $(Get-HealthCode 'http://127.0.0.1:4201/api/local/historical-campaigns/portal/home')"
    return
}
foreach ($port in 4200, 4201) {
    $connection = [Net.Sockets.TcpClient]::new()
    try {
        try { $null = $connection.ConnectAsync('127.0.0.1', $port).Wait(500) } catch [AggregateException] {}
        if ($connection.Connected) { throw "Port $port is already in use." }
    } finally { $connection.Dispose() }
}
$branch = git -C $checkout branch --show-current
if ($branch -ne 'integration/acceptance-20261204') { throw 'Expected the acceptance integration branch.' }
$commit = git -C $checkout rev-parse --short HEAD
if (!(Test-Path -LiteralPath (Join-Path $checkout 'tools/hist11a/catalog.json'))) {
    throw 'The private local catalogue input is missing.'
}
$localEnvironment = Join-Path $checkout 'src/environments/environment.acceptance.ts'
if (!(Test-Path -LiteralPath $localEnvironment)) {
    @(
        'export const environment = {'
        '  production: false,'
        "  apiUrl: '',"
        "  googleClientId: '',"
        "  gaMeasurementId: '',"
        '  idleTimeoutMinutes: { admin: 15, regular: 30 },'
        '};'
    ) | Set-Content -LiteralPath $localEnvironment -Encoding ascii
}
$node = (Get-Command node).Source
$cli = & $node -p "require.resolve('@angular/cli/bin/ng.js', { paths: [process.argv[1]] })" $checkout
if ($LASTEXITCODE -ne 0) { throw 'Angular CLI could not be resolved.' }
$null = New-Item -ItemType Directory -Path $runtime -Force
$pem = foreach ($location in 'CurrentUser', 'LocalMachine') {
    $store = [Security.Cryptography.X509Certificates.X509Store]::new('Root', $location)
    try {
        $store.Open('ReadOnly')
        foreach ($certificate in $store.Certificates) {
            '-----BEGIN CERTIFICATE-----'
            [Convert]::ToBase64String($certificate.RawData, [Base64FormattingOptions]::InsertLineBreaks)
            '-----END CERTIFICATE-----'
        }
    } finally { $store.Close() }
}
if (!$pem) { throw 'Windows trusted roots could not be read.' }
$env:NODE_EXTRA_CA_CERTS = Join-Path $runtime 'acceptance-windows-roots.pem'
$pem | Set-Content -LiteralPath $env:NODE_EXTRA_CA_CERTS -Encoding ascii
$env:HAMONYM_ACCEPTANCE_READ_ONLY = '1'
$env:HAMONYM_LOCAL_PORTAL_PUBLISH = if ($EnableLocalPortalPublication) { '1' } else { '0' }
$started = @()
try {
    foreach ($service in @(
        @{name='catalogue'; arguments='tools/hist11a/catalog-server.cjs'},
        @{name='angular'; arguments='"' + $cli + '" serve --configuration acceptance --host 127.0.0.1 --port 4200'}
    )) {
        $options = @{
            FilePath = $node
            ArgumentList = $service.arguments
            WorkingDirectory = $checkout
            WindowStyle = 'Hidden'
            PassThru = $true
            RedirectStandardOutput = Join-Path $runtime "acceptance-$($service.name).out.log"
            RedirectStandardError = Join-Path $runtime "acceptance-$($service.name).err.log"
        }
        $process = Start-Process @options
        $started += [pscustomobject]@{
            service=$service.name; id=$process.Id; started=$process.StartTime.ToUniversalTime().Ticks.ToString(); commit=$commit
        }
        ConvertTo-Json -InputObject @($started) | Set-Content -LiteralPath $statePath -Encoding ascii
    }
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
        if (!(Get-OwnedProcess $started[0]) -or !(Get-OwnedProcess $started[1])) {
            throw "An acceptance process exited. See the logs in $runtime."
        }
        if ((Get-HealthCode 'http://127.0.0.1:4200/') -eq '200' -and
            (Get-HealthCode 'http://127.0.0.1:4200/api/local/historical-campaigns/portal/home') -eq '200') {
            Write-Output "Acceptance running at http://localhost:4200/ ($branch $commit plus working tree)"
            return
        }
        Start-Sleep -Seconds 3
    } while ((Get-Date) -lt $deadline)
    throw "Acceptance did not become ready. See the logs in $runtime."
} catch {
    foreach ($entry in $started) {
        $process = Get-OwnedProcess $entry
        if ($process) { Stop-Process -InputObject $process }
    }
    throw
}
