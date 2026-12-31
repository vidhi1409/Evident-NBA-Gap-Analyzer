# Evident — Windows setup script (PowerShell)
# Run from the project root:  powershell -ExecutionPolicy Bypass -File scripts/setup-windows.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not (Test-Path "backend/.env")) {
  Copy-Item ".env.example" "backend/.env"
  Write-Host "Created backend/.env from .env.example. Set EVIDENT_JWT_SECRET before production use."
}

Write-Host "Installing backend Python dependencies..."
if (-not (Test-Path "backend/.venv/Scripts/python.exe")) {
  py -3.11 -m venv backend/.venv
}
& backend/.venv/Scripts/python.exe -m pip install --upgrade pip
& backend/.venv/Scripts/python.exe -m pip install -r backend/requirements.txt

Write-Host "Installing frontend dependencies..."
npm ci

Write-Host "Checking database connectivity, applying migrations and verifying schema (SQLite default)..."
Push-Location backend
& .venv/Scripts/python.exe -m app.startup
$exitCode = $LASTEXITCODE
Pop-Location
if ($exitCode -ne 0) {
  Write-Host "ERROR: database setup failed (exit $exitCode)."
  exit $exitCode
}

Write-Host "Building production frontend..."
npm run build

Write-Host "Setup complete. Start with: powershell -ExecutionPolicy Bypass -File scripts/start-windows.ps1"
