<#
.SYNOPSIS
    Start the YouTube Verbatim Transcript Studio (FastAPI backend + Next.js frontend).

.DESCRIPTION
    Launches the FastAPI backend on http://127.0.0.1:8000 and the Next.js frontend
    on http://localhost:3000 in one command. Press Ctrl+C to stop both servers cleanly.

.PARAMETER Prod
    Run the Next.js production server (`npm run start`) instead of `npm run dev`.
#>
[CmdletBinding()]
param(
    [switch]$Prod
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $RootDir "backend"
$FrontendDir = Join-Path $RootDir "frontend"
$UvicornExe = Join-Path $BackendDir ".venv\Scripts\uvicorn.exe"
$NodeModules = Join-Path $FrontendDir "node_modules"

if (-not (Test-Path $UvicornExe)) {
    Write-Error "Backend virtual environment not found at '$UvicornExe'. Run setup first: cd backend; python -m venv .venv; .\.venv\Scripts\pip install -r requirements.txt"
    exit 1
}

if (-not (Test-Path $NodeModules)) {
    Write-Error "Frontend dependencies not found at '$NodeModules'. Run setup first: cd frontend; npm install"
    exit 1
}

if ($Prod -and -not (Test-Path (Join-Path $FrontendDir ".next"))) {
    Write-Error "Production build not found in frontend\.next. Run 'cd frontend; npm run build' first or run .\start.ps1 without -Prod."
    exit 1
}

$npmCmd = if ($Prod) { "start" } else { "dev" }

Write-Host ""
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  Verbatim - YouTube Transcript & English Shadowing Studio" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  Web App  : http://localhost:3000" -ForegroundColor Green
Write-Host "  API Docs : http://127.0.0.1:8000/docs" -ForegroundColor Green
Write-Host "  Mode     : $(if ($Prod) { 'Production' } else { 'Development' })" -ForegroundColor Yellow
Write-Host "  Press Ctrl+C to stop both servers cleanly." -ForegroundColor DarkGray
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host ""

$backendProc = $null
$frontendProc = $null

try {
    Write-Host "[backend]  Starting FastAPI on http://127.0.0.1:8000 ..." -ForegroundColor Gray
    $backendProc = Start-Process -FilePath $UvicornExe `
        -ArgumentList "main:app", "--host", "127.0.0.1", "--port", "8000" `
        -WorkingDirectory $BackendDir `
        -NoNewWindow `
        -PassThru

    Write-Host "[frontend] Starting Next.js ($npmCmd) on http://localhost:3000 ..." -ForegroundColor Gray
    $frontendProc = Start-Process -FilePath "cmd.exe" `
        -ArgumentList "/c", "npm run $npmCmd" `
        -WorkingDirectory $FrontendDir `
        -NoNewWindow `
        -PassThru

    while ($true) {
        if ($backendProc.HasExited) {
            Write-Warning "[backend] FastAPI process exited with code $($backendProc.ExitCode)."
            break
        }
        if ($frontendProc.HasExited) {
            Write-Warning "[frontend] Next.js process exited with code $($frontendProc.ExitCode)."
            break
        }
        Start-Sleep -Milliseconds 500
    }
}
finally {
    Write-Host ""
    Write-Host "Stopping servers..." -ForegroundColor Yellow

    if ($frontendProc -and -not $frontendProc.HasExited) {
        # Kill entire process tree spawned by cmd.exe / npm
        & taskkill.exe /PID $frontendProc.Id /T /F 2>$null | Out-Null
    }
    if ($backendProc -and -not $backendProc.HasExited) {
        & taskkill.exe /PID $backendProc.Id /T /F 2>$null | Out-Null
    }

    Write-Host "All servers stopped." -ForegroundColor Green
}
