param([string]$Label = 'stage384-qwen25')
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
if ($Label -notmatch '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$') { throw 'Invalid label' }
$root = (Get-Location).Path
$dest = Join-Path $root "$Label-review"
$zip = "$dest.zip"
$run = Join-Path $root "world-food-stage3-v13/$Label"
if ((Test-Path $dest) -or (Test-Path $zip) -or (Test-Path $run)) { throw 'Use a new label; existing results are preserved' }
New-Item -ItemType Directory $dest | Out-Null
function Run-Check($Name, $Exe, [string[]]$Arguments) {
    Write-Host "Running $Name"
    $old = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        & $Exe @Arguments 2>&1 | Out-File (Join-Path $dest "$Name.txt") -Encoding utf8
        $code = $LASTEXITCODE
    } finally { $ErrorActionPreference = $old }
    Add-Content (Join-Path $dest 'status.txt') "$Name exit=$code"
    if ($code -ne 0) { throw "$Name failed ($code)" }
}
$failed = $false
$oldModel = $env:STAGE3_MODEL
try {
    $env:STAGE3_MODEL = 'Qwen/Qwen2.5-7B-Instruct-AWQ'
    Run-Check 'new-tests' 'node' @('--test','tests/world-food-stage384.test.mjs')
    Run-Check 'all-tests' 'npm.cmd' @('test')
    Run-Check 'typescript' 'npx.cmd' @('tsc','--noEmit')
    Run-Check 'build' 'npm.cmd' @('run','build')
    Run-Check 'probe' 'node' @('--env-file-if-exists=.env','--env-file-if-exists=.env.local','scripts/world-food-stage36.mjs','check')
    Run-Check 'benchmark' 'node' @('--env-file-if-exists=.env','--env-file-if-exists=.env.local','scripts/world-food-stage384.mjs','run',$Label)
    Run-Check 'report' 'node' @('scripts/world-food-stage384.mjs','report',$Label)
} catch {
    $failed = $true
    Add-Content (Join-Path $dest 'status.txt') "FAILED: $($_.Exception.Message)"
} finally {
    $env:STAGE3_MODEL = $oldModel
    if (Test-Path $run) { Get-ChildItem $run -File | Where-Object { $_.Name -in @('manifest.json','results.jsonl','debug.jsonl','complete.json') } | Copy-Item -Destination $dest }
    Copy-Item 'scripts/world-food-stage384*.mjs' $dest
    Copy-Item 'tests/world-food-stage384.test.mjs' $dest
    Copy-Item 'scripts/world-food-stage384-review.ps1' $dest
    foreach ($item in @(@('docker-status','docker','ps','-a'),@('gpu-status','nvidia-smi'),@('git-status','git','status','--short'))) {
        try { $exe=$item[1]; $args2=@($item | Select-Object -Skip 2); & $exe @args2 2>&1 | Out-File (Join-Path $dest "$($item[0]).txt") -Encoding utf8 } catch { Add-Content (Join-Path $dest 'status.txt') "Optional diagnostic failed: $($item[0])" }
    }
    Compress-Archive -Path "$dest/*" -DestinationPath $zip
    Write-Host "Review ZIP: $zip"
}
if ($failed) { exit 1 }
