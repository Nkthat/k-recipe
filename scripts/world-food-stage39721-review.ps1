param([string]$Label = 'stage39721-independent', [string]$Prior = 'stage392-knowledge', [ValidateSet('run','offline')][string]$Mode = 'run')
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
if ($Label -notmatch '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$') { throw 'Invalid label' }
$root = (Get-Location).Path
$dest = Join-Path $root "$Label-review"
$zip = "$dest.zip"
$run = Join-Path $root "world-food-stage3-v21/$Label"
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
    Run-Check 'new-tests' 'node' @('--test','tests/world-food-stage3972.test.mjs')
    $testFiles = @(Get-ChildItem (Join-Path $root 'tests') -Recurse -File | Where-Object { $_.Name -match '[.]test[.](mjs|cjs|js|ts)$' } | Select-Object -ExpandProperty FullName | Sort-Object -Unique)
    if ($testFiles.Count -eq 0) { throw 'No tests found' }
    $testFiles | Out-File (Join-Path $dest 'test-files.txt') -Encoding utf8
    Run-Check 'runner-tests' 'node' @('--test','tests/world-food-stage39721.test.mjs')
    Run-Check 'all-tests' 'node' @('scripts/run-tests-stage39721.cjs')
    Run-Check 'typescript' 'npx.cmd' @('tsc','--noEmit')
    Run-Check 'build' 'npm.cmd' @('run','build')
    $knowledgeArgs = @('scripts/world-food-stage3972.mjs',$Mode,$Label,$Prior)
    Run-Check 'knowledge' 'node' $knowledgeArgs
} catch {
    $failed = $true
    Add-Content (Join-Path $dest 'status.txt') "FAILED: $($_.Exception.Message)"
} finally {
    $env:STAGE3_MODEL = $oldModel
    if (Test-Path $run) { Get-ChildItem $run -File | Where-Object { $_.Name -in @('manifest.json','results.json','snapshot.json','baseline.json','diagnostics.json','comparison.json') } | Copy-Item -Destination $dest }
    Copy-Item 'scripts/world-food-stage3972*.mjs' $dest
    Copy-Item 'tests/world-food-stage3972.test.mjs' (Join-Path $dest 'world-food-stage3972.test.mjs.txt')
    Copy-Item 'scripts/world-food-stage39721-review.ps1' $dest
    Copy-Item 'scripts/run-tests-stage39721.cjs' $dest
    Copy-Item 'tests/world-food-stage39721.test.mjs' (Join-Path $dest 'world-food-stage39721.test.mjs.txt')
    foreach ($item in @(@('docker-status','docker','ps','-a'),@('gpu-status','nvidia-smi'),@('git-status','git','status','--short'))) {
        try { $exe=$item[1]; $args2=@($item | Select-Object -Skip 2); & $exe @args2 2>&1 | Out-File (Join-Path $dest "$($item[0]).txt") -Encoding utf8 } catch { Add-Content (Join-Path $dest 'status.txt') "Optional diagnostic failed: $($item[0])" }
    }
    Compress-Archive -Path "$dest/*" -DestinationPath $zip
    Write-Host "Review ZIP: $zip"
}
if ($failed) { exit 1 }
