param([ValidateSet('offline','mock','live')][string]$Mode='offline')
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '..')
function Check { if ($LASTEXITCODE -ne 0) { throw "Command failed: $LASTEXITCODE" } }
node --test tests/world-food-stage310.test.mjs; Check
npm test; Check
npx --no-install tsc --noEmit; Check
npm run build; Check
$label = "$Mode-$(Get-Date -Format yyyyMMdd-HHmmss)"
node scripts/world-food-stage310.mjs $Mode $label; Check
Write-Host "Review: world-food-stage3-v28/$label" 
