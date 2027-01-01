param([ValidateSet('fixed','optimized','both')][string]$Mode = 'both', [ValidatePattern('^qwen3-8b[a-z0-9_-]{0,32}$')][string]$Label = 'qwen3-8b-v372', [switch]$AllowDowntime)
$ErrorActionPreference = 'Stop'
function D { & docker @args; if ($LASTEXITCODE -ne 0) { throw 'Docker command failed' } }
$original = 'epic_dhawan'
$comparison = 'k-recipe-' + $Label
$model = 'Qwen/Qwen3-8B-AWQ'
$info = (D inspect $original | ConvertFrom-Json)[0]
if (-not $info.State.Running) { throw 'Original container must be running' }
$image = $info.Image
$mount = @($info.Mounts | Where-Object { $_.Destination -eq '/root/.cache/huggingface' -and $_.Type -eq 'bind' })
if ($mount.Count -ne 1) { throw 'Expected one Hugging Face bind mount' }
$bind = "type=bind,source=$($mount[0].Source),target=/root/.cache/huggingface"
if (-not $AllowDowntime) { throw 'Explicit -AllowDowntime required' }
$modes = if ($Mode -eq 'both') { @('fixed','optimized') } else { @($Mode) }
$labels = @($modes | ForEach-Object { "$Label-$_" })
foreach ($n in $labels) { if (Test-Path "world-food-stage3-v8/benchmark/$n") { throw 'Run label already exists' } }
& node scripts/world-food-stage372.mjs preflight @labels
if ($LASTEXITCODE -ne 0) { throw 'Preflight failed' }
if (-not (Test-Path 'world-food-stage3-v8/snapshot.json')) { throw 'Missing snapshot' }
if (@(D ps -a --format '{{.Names}}') -contains $comparison) { throw 'Comparison container already exists; inspect it manually' }
D run --rm --mount $bind --entrypoint python3 $image -c 'import sys; from huggingface_hub import snapshot_download; snapshot_download(sys.argv[1], local_files_only=True)' $model
$key = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
$oldKey = $env:STAGE371_KEY
$attemptedStop = $false
$attemptedCreate = $false
try {
    $attemptedStop = $true
    D stop $original | Out-Null
    $attemptedCreate = $true
    D run -d --name $comparison --gpus all --mount $bind -p '127.0.0.1:8001:8000' -e HF_HUB_OFFLINE=1 $image --model $model --quantization awq --max-model-len 16384 --gpu-memory-utilization 0.9 --max-num-seqs 1 --api-key $key | Out-Null
    $ready = $false
    for ($i=0; $i -lt 120; $i++) {
        try { $r = Invoke-RestMethod -Uri 'http://127.0.0.1:8001/v1/models' -Headers @{Authorization="Bearer $key"} -TimeoutSec 3; if ($r.data.id -contains $model) { $ready=$true; break } } catch {}
        if ((D inspect --format '{{.State.Running}}' $comparison) -ne 'true') { throw 'Comparison container exited; inspect logs locally' }
        Start-Sleep -Seconds 5
    }
    if (-not $ready) { throw 'Comparison readiness timeout' }
    $env:STAGE371_KEY = $key
    foreach ($m in $modes) {
        & node --env-file-if-exists=.env --env-file-if-exists=.env.local scripts/world-food-stage372.mjs run "$Label-$m" $m
        if ($LASTEXITCODE -ne 0) { throw 'Benchmark failed' }
    }
} finally {
    $env:STAGE371_KEY = $oldKey
    try {
        if ($attemptedCreate -and (@(D ps -a --format '{{.Names}}') -contains $comparison)) { D stop $comparison | Out-Null }
    } finally {
        if ($attemptedStop) {
            D start $original | Out-Null
            $restored = $false
            for ($j=0; $j -lt 120; $j++) {
                try { $h = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8000/health' -TimeoutSec 3; if ($h.StatusCode -eq 200) { $restored=$true; break } } catch {}
                Start-Sleep -Seconds 5
            }
            if (-not $restored) { throw 'Original API health timeout; manual recovery required' }
            & node --env-file-if-exists=.env --env-file-if-exists=.env.local scripts/world-food-stage36.mjs check
            if ($LASTEXITCODE -ne 0) { throw 'Original structured output probe failed' }
            Write-Host 'Original API restored and probe passed'
        }
    }
}
& node scripts/world-food-stage372.mjs report @labels
if ($LASTEXITCODE -ne 0) { throw 'Report failed' }
