# Evident - Windows local start script (PowerShell)
# 1. Checks database connectivity, applies pending Alembic migrations and verifies the schema.
# 2. Starts FastAPI on http://127.0.0.1:8000 and waits for a successful health check.
# 3. Starts Vite on http://127.0.0.1:5180.
# Requires Tesseract OCR (with eng, hin, mar language packs) for real OCR.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$backendDir = Join-Path $root "backend"
$python = Join-Path $backendDir ".venv\Scripts\python.exe"

if (-not (Test-Path $python)) {
  Write-Host "ERROR: backend Python environment not found. Run: powershell -ExecutionPolicy Bypass -File scripts/setup-windows.ps1"
  exit 1
}
if (-not (Test-Path (Join-Path $root "node_modules"))) {
  Write-Host "ERROR: frontend dependencies not found. Run: powershell -ExecutionPolicy Bypass -File scripts/setup-windows.ps1"
  exit 1
}

# Step 1: database connectivity, pending migrations and schema verification.
# Existing records are preserved; no manual migration command is needed after an update.
Write-Host "Checking database connectivity, applying pending migrations and verifying schema..."
Push-Location $backendDir
try {
  & $python -m app.startup
  $exitCode = $LASTEXITCODE
} finally {
  Pop-Location
}
if ($exitCode -ne 0) {
  Write-Host "ERROR: database startup check failed (exit $exitCode). Uvicorn was not started."
  exit $exitCode
}

# Step 2: start the backend unless it is already healthy, then verify /api/health.
$backendUrl = "http://127.0.0.1:8000"
$health = $null
try {
  $health = Invoke-RestMethod -Uri "$backendUrl/api/health" -TimeoutSec 3
} catch { }

if ($null -eq $health -or $health.status -ne "ok") {
  Write-Host "Starting backend on $backendUrl ..."
  $dataDir = Join-Path $backendDir "data"
  if (-not (Test-Path $dataDir)) {
    New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
  }
  $outLog = Join-Path $dataDir "uvicorn.out.log"
  $errLog = Join-Path $dataDir "uvicorn.err.log"
  $backend = Start-Process -FilePath $python -ArgumentList @("-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000") -WorkingDirectory $backendDir -RedirectStandardOutput $outLog -RedirectStandardError $errLog -WindowStyle Minimized -PassThru

  $healthy = $false
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Milliseconds 500
    if ($backend.HasExited) { break }
    try {
      $health = Invoke-RestMethod -Uri "$backendUrl/api/health" -TimeoutSec 2
      if ($health.status -eq "ok") {
        $healthy = $true
        break
      }
    } catch { }
  }
  if (-not $healthy) {
    Write-Host "ERROR: backend health check failed at $backendUrl/api/health."
    if (Test-Path $errLog) {
      Write-Host "Last backend log lines:"
      Get-Content $errLog -Tail 30 | ForEach-Object { Write-Host "  $_" }
    }
    exit 1
  }
} else {
  Write-Host "Backend is already running on $backendUrl."
}

Write-Host "Backend health check passed (status: $($health.status), environment: $($health.environment), schema revision: $($health.schemaRevision))."

# Step 3: start the frontend.
Write-Host "Starting frontend on http://127.0.0.1:5180 ..."
Start-Process -FilePath "powershell" -ArgumentList @("-NoExit", "-Command", "Set-Location '$root'; npm run dev -- --host 127.0.0.1 --port 5180")

Write-Host "Backend: http://127.0.0.1:8000  (health: /api/health, docs: /api/docs)"
Write-Host "Frontend: http://127.0.0.1:5180"
Write-Host "A clean database opens the first-time institution setup page. For an isolated demo database only, run backend/.venv/Scripts/python.exe backend/scripts/seed_demo.py and set EVIDENT_DEMO_ACCOUNTS=true."
