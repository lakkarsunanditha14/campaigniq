<#
.SYNOPSIS
  Start CampaignIQ locally in demo mode: the API on 127.0.0.1:8000 and the web interface on localhost:5173.

.DESCRIPTION
  Demo mode needs no API key and makes no model calls. The script checks the prerequisites, generates the
  synthetic demo dataset if it is missing, installs the frontend packages on first run (npm ci, from the
  lock file), then starts both servers in their own windows. Close those windows to stop them.

  -Production serves the built interface from the API on one port (http://127.0.0.1:8000) instead.

.EXAMPLE
  ./start.ps1
  ./start.ps1 -Production
#>
[CmdletBinding()]
param([switch]$Production)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
# The decision engine is the pinned copy in engine/ unless CAMPAIGNIQ_ENGINE_DIR names another one.
$engine = if ($env:CAMPAIGNIQ_ENGINE_DIR) { $env:CAMPAIGNIQ_ENGINE_DIR } else { Join-Path $root 'engine' }

function Require($cmd, $hint) {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { throw "$cmd was not found. $hint" }
}
Require python 'Install Python 3.11 or later.'
Require npm 'Install Node.js 22 LTS.'
if (-not (Test-Path (Join-Path $engine 'campaign_agent\__init__.py'))) {
  throw "Decision engine not found at $engine. Run: python scripts/sync_engine.py <engine code folder>"
}

if (-not (Test-Path (Join-Path $root 'demo_data\dataset\marketing_requests.csv'))) {
  Write-Host 'Generating the synthetic demo dataset...'
  python (Join-Path $root 'demo_data\generate.py')
}

$frontend = Join-Path $root 'frontend'
if (-not (Test-Path (Join-Path $frontend 'node_modules'))) {
  Write-Host 'Installing frontend packages (npm ci)...'
  Push-Location $frontend; try { npm ci } finally { Pop-Location }
}

# Demo mode, explicitly: live model calls stay off unless someone configures them on purpose.
$env:CAMPAIGNIQ_MODE = 'demo'
$env:CAMPAIGNIQ_ENGINE_DIR = (Resolve-Path $engine).Path
$env:PYTHONUTF8 = '1'
$backend = Join-Path $root 'backend'

if ($Production) {
  Push-Location $frontend; try { npm run build } finally { Pop-Location }
  $env:CAMPAIGNIQ_STATIC_DIR = Join-Path $frontend 'dist'
  Write-Host 'CampaignIQ: http://127.0.0.1:8000  (Ctrl+C to stop)'
  Push-Location $backend; try { python -m uvicorn campaigniq_api.main:app --host 127.0.0.1 --port 8000 } finally { Pop-Location }
  return
}

Start-Process powershell -WorkingDirectory $backend -ArgumentList '-NoExit', '-Command',
  'python -m uvicorn campaigniq_api.main:app --host 127.0.0.1 --port 8000'
Start-Process powershell -WorkingDirectory $frontend -ArgumentList '-NoExit', '-Command', 'npm run dev'
Write-Host 'API:            http://127.0.0.1:8000/api/docs'
Write-Host 'Web interface:  http://localhost:5173'
