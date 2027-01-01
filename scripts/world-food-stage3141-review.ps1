[CmdletBinding()]
param([switch]$Live,[switch]$SkipRegression,[switch]$OpenDashboard)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
$addedKey = $false
try {
    $time = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
    $review = Join-Path (Get-Location) "stage3141-local-review-$time"
    New-Item -ItemType Directory -Path $review | Out-Null
    $failed = $false
    function Run-Logged([string]$Name,[string[]]$Arguments) {
        $log = Join-Path $review "$Name.log"
        # Native command stderr must be captured, including on Windows PowerShell 5.
        $oldEAP = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        try { & node @Arguments *> $log; $exit = $LASTEXITCODE } finally { $ErrorActionPreference = $oldEAP }
        if ($exit -ne 0) { Write-Host "FAIL $Name (exit $exit): $log"; return $false }
        Write-Host "PASS ${Name}: $log"
        return $true
    }
    if (!(Run-Logged 'test' @('--test','tests/world-food-stage314.test.mjs','tests/world-food-stage3141.test.mjs'))) { $failed = $true }
    if (!$SkipRegression) {
        $tests = @(Get-ChildItem -LiteralPath 'tests' -Filter 'world-food*.test.mjs' | Sort-Object Name | ForEach-Object { $_.FullName })
        if (!(Run-Logged 'regression' (@('--test') + $tests))) { $failed = $true }
    }
    $freshReports = $true
    foreach ($mode in @('offline','mock')) {
        $started = [DateTime]::UtcNow
        if (!(Run-Logged $mode @('scripts/world-food-stage3141.mjs',$mode))) { $failed = $true }
        $m = Get-Item -LiteralPath "stage3141-review/$mode/manifest.json" -ErrorAction SilentlyContinue
        if ($m -and $m.LastWriteTimeUtc -ge $started.AddSeconds(-1)) { Copy-Item -LiteralPath "stage3141-review/$mode" -Destination $review -Recurse -Force } else { $freshReports = $false; $failed = $true }
    }
    if ($Live) {
        if (!$env:STAGE310_ENDPOINT) { $env:STAGE310_ENDPOINT = 'http://127.0.0.1:8000/v1/chat/completions' }
        if (!$env:STAGE310_API_KEY) {
            $secure = Read-Host 'vLLM API key' -AsSecureString
            $credential = New-Object System.Management.Automation.PSCredential('api', $secure)
            $env:STAGE310_API_KEY = $credential.GetNetworkCredential().Password
            $addedKey = $true
        }
        $started = [DateTime]::UtcNow
        if (!(Run-Logged 'live' @('scripts/world-food-stage3141.mjs','live'))) { $failed = $true }
        $m = Get-Item -LiteralPath 'stage3141-review/live/manifest.json' -ErrorAction SilentlyContinue
        if ($m -and $m.LastWriteTimeUtc -ge $started.AddSeconds(-1)) { Copy-Item -LiteralPath 'stage3141-review/live' -Destination $review -Recurse -Force } else { $failed = $true }
    }
    if ($freshReports) {
        $dashboardArgs = @('scripts/world-food-stage3141-dashboard.mjs')
        if ($Live -and $m -and $m.LastWriteTimeUtc -ge $started.AddSeconds(-1)) { $dashboardArgs += '--live' }
        if (!(Run-Logged 'dashboard' $dashboardArgs)) { $failed = $true; $freshReports = $false }
        else { Copy-Item -LiteralPath 'stage3141-web/index.html' -Destination (Join-Path $review 'dashboard.html') -Force }
    }
    $summary = [ordered]@{ generated_at=(Get-Date).ToString('o'); failed=$failed; live_requested=[bool]$Live; regression_skipped=[bool]$SkipRegression; production_deployed=$false }
    $summary | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $review 'summary.json') -Encoding UTF8
    Compress-Archive -Path (Join-Path $review '*') -DestinationPath "$review.zip" -Force
    Write-Host "Review ZIP: $review.zip"
    if ($OpenDashboard -and $freshReports) { Start-Process (Resolve-Path 'stage3141-web/index.html').Path }
    if ($failed) { throw "One or more verification gates failed. See $review.zip" }
} finally {
    if ($addedKey) { Remove-Item Env:STAGE310_API_KEY -ErrorAction SilentlyContinue }
    Pop-Location
}
