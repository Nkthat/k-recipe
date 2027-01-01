param([switch]$Live,[switch]$Quick)
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$stamp=Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$folder=Join-Path $env:TEMP "stage3113-$stamp"
New-Item -ItemType Directory -Path $folder | Out-Null
$script:failed=$false
function Run-Check($Name,[scriptblock]$Command) {
    $log=Join-Path $folder "$Name.log"
    try { & $Command *> $log; $code=$LASTEXITCODE } catch { $code=1; 'Command execution failed' | Add-Content $log }
    "EXIT CODE: $code" | Add-Content $log
    if ($code -ne 0) { $script:failed=$true }
    Write-Host "$Name : $code"
}
Run-Check 'individual' { node --test tests/world-food-stage3113.test.mjs }
if (-not $Quick) { Run-Check 'all-tests' { npm test }
Run-Check 'typescript' { npx --no-install tsc --noEmit }
Run-Check 'build' { npm run build } }
$modes=@('offline','mock'); if ($Live) { $modes+= 'live' }
foreach ($mode in $modes) {
    $label="$mode-$stamp"
    Run-Check $mode { node scripts/world-food-stage3113.mjs $mode $label }
    $dir="world-food-stage3-v42/$label"
    if (Test-Path $dir) { Copy-Item $dir $folder -Recurse }
}
$zip=Join-Path $HOME "Downloads/stage3113-review-$stamp.zip"
Compress-Archive -Path "$folder/*" -DestinationPath $zip
Write-Host "ZIP: $zip"
if ($script:failed) { exit 1 }
