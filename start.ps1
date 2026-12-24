<#
.SYNOPSIS
    Start the YouTube Verbatim Transcript Studio (FastAPI backend + Next.js frontend + optional Cloudflare Tunnel).

.DESCRIPTION
    Launches the FastAPI backend on http://127.0.0.1:8000 and the Next.js frontend
    on http://localhost:3000 in one command. Pass -Tunnel to expose the local FastAPI
    backend through a Cloudflare Quick Tunnel (cloudflared) and automatically sync
    BACKEND_ORIGIN to the live Cloudflare Worker (https://yt-transcript.ext-ompe.workers.dev).
    Press Ctrl+C to stop all processes cleanly.

.PARAMETER Prod
    Run the Next.js production server (`npm run start`) instead of `npm run dev`.

.PARAMETER Tunnel
    Start a Cloudflare Quick Tunnel (`cloudflared tunnel --url http://127.0.0.1:8000`)
    and automatically update the Cloudflare Worker `BACKEND_ORIGIN` secret.

.PARAMETER BackendOnly
    Skip launching the local Next.js frontend (useful with -Tunnel when accessing the
    live Cloudflare URL from phone/browser).

.PARAMETER SkipWorkerSync
    When used with -Tunnel, start cloudflared and display the tunnel URL without
    running `wrangler secret put BACKEND_ORIGIN`.

.PARAMETER Port
    Local port for FastAPI backend (default: 8000).
#>
[CmdletBinding()]
param(
    [switch]$Prod,
    [switch]$Tunnel,
    [switch]$BackendOnly,
    [switch]$SkipWorkerSync,
    [int]$Port = 8000
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $RootDir "backend"
$FrontendDir = Join-Path $RootDir "frontend"
$UvicornExe = Join-Path $BackendDir ".venv\Scripts\uvicorn.exe"
$NodeModules = Join-Path $FrontendDir "node_modules"
$LiveWorkerUrl = "https://yt-transcript.ext-ompe.workers.dev"

function Resolve-CloudflaredExe {
    $cmd = Get-Command cloudflared -ErrorAction SilentlyContinue
    if ($cmd) {
        return $cmd.Source
    }
    $candidates = @(
        "$env:LOCALAPPDATA\cloudflared\cloudflared.exe",
        "$env:ProgramFiles\cloudflared\cloudflared.exe",
        "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe",
        "$env:LOCALAPPDATA\Microsoft\WinGet\Links\cloudflared.exe",
        "$env:USERPROFILE\scoop\shims\cloudflared.exe"
    )
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path $candidate)) {
            return $candidate
        }
    }
    return $null
}

function Test-BackendHealth {
    param(
        [int]$TargetPort = 8000
    )
    try {
        $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$TargetPort/api/health" -TimeoutSec 2 -ErrorAction Stop
        return ($resp.status -eq "ok")
    }
    catch {
        return $false
    }
}

function Get-PortListenerInfo {
    param(
        [int]$TargetPort = 8000
    )
    $conn = Get-NetTCPConnection -LocalPort $TargetPort -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $conn) {
        return $null
    }
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($conn.OwningProcess)" -ErrorAction SilentlyContinue
    return [PSCustomObject]@{
        PID         = $conn.OwningProcess
        Name        = if ($proc) { $proc.Name } else { "unknown" }
        CommandLine = if ($proc) { $proc.CommandLine } else { "" }
    }
}

function Wait-ForBackendHealth {
    param(
        [int]$TargetPort = 8000,
        [System.Diagnostics.Process]$Process = $null,
        [int]$TimeoutSeconds = 20
    )
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        if ($Process -and $Process.HasExited) {
            return $false
        }
        if (Test-BackendHealth -TargetPort $TargetPort) {
            return $true
        }
        Start-Sleep -Milliseconds 400
    }
    return $false
}

function Wait-ForTunnelUrl {
    param(
        [string[]]$LogFiles,
        [System.Diagnostics.Process]$Process,
        [int]$TimeoutSeconds = 30
    )
    $pattern = "https://[a-z0-9-]+\.trycloudflare\.com"
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        if ($Process.HasExited) {
            return $null
        }
        foreach ($logFile in $LogFiles) {
            if (Test-Path $logFile) {
                $content = Get-Content -Path $logFile -Raw -ErrorAction SilentlyContinue
                if ($content -and ($content -match $pattern)) {
                    return $Matches[0]
                }
            }
        }
        Start-Sleep -Milliseconds 300
    }
    return $null
}

function Sync-WorkerBackendOrigin {
    param(
        [string]$OriginUrl,
        [string]$WorkingDir
    )
    $npxCmd = Get-Command npx.cmd -ErrorAction SilentlyContinue
    if (-not $npxCmd) {
        $npxCmd = Get-Command npx -ErrorAction SilentlyContinue
    }
    if (-not $npxCmd) {
        Write-Warning "[tunnel] 'npx' not found; cannot auto-sync BACKEND_ORIGIN to Cloudflare Worker."
        return $false
    }

    Write-Host "[tunnel]   Syncing BACKEND_ORIGIN to Cloudflare Worker..." -ForegroundColor Cyan
    Push-Location $WorkingDir
    try {
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            $output = ($OriginUrl | & $npxCmd.Source --yes wrangler secret put BACKEND_ORIGIN 2>&1)
            $exitCode = $LASTEXITCODE
        }
        finally {
            $ErrorActionPreference = $prevPref
        }
        if ($exitCode -eq 0) {
            Write-Host "[tunnel]   Cloudflare Worker BACKEND_ORIGIN updated!" -ForegroundColor Green
            return $true
        }
        Write-Warning "[tunnel]   Failed to sync BACKEND_ORIGIN (exit code $exitCode)."
        $output | ForEach-Object { Write-Host "           $_" -ForegroundColor DarkYellow }
        return $false
    }
    finally {
        Pop-Location
    }
}

if (-not (Test-Path $UvicornExe)) {
    Write-Error "Backend virtual environment not found at '$UvicornExe'. Run setup first: cd backend; python -m venv .venv; .\.venv\Scripts\pip install -r requirements.txt"
    exit 1
}

if (-not $BackendOnly) {
    if (-not (Test-Path $NodeModules)) {
        Write-Error "Frontend dependencies not found at '$NodeModules'. Run setup first: cd frontend; npm install"
        exit 1
    }

    if ($Prod -and -not (Test-Path (Join-Path $FrontendDir ".next"))) {
        Write-Error "Production build not found in frontend\.next. Run 'cd frontend; npm run build' first or run .\start.ps1 without -Prod."
        exit 1
    }
}

$CloudflaredExe = $null
if ($Tunnel) {
    $CloudflaredExe = Resolve-CloudflaredExe
    if (-not $CloudflaredExe) {
        Write-Error "cloudflared not found. Install it first with: winget install --id Cloudflare.cloudflared -e"
        exit 1
    }
}

$npmCmd = if ($Prod) { "start" } else { "dev" }
$modeLabel = if ($BackendOnly) {
    "Backend Only"
} elseif ($Prod) {
    "Production"
} else {
    "Development"
}
if ($Tunnel) {
    $modeLabel = "$modeLabel + Cloudflare Tunnel"
}

Write-Host ""
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  Verbatim - YouTube Transcript & English Shadowing Studio" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan
if (-not $BackendOnly) {
    Write-Host "  Local App : http://localhost:3000" -ForegroundColor Green
}
Write-Host "  API Docs  : http://127.0.0.1:$Port/docs" -ForegroundColor Green
if ($Tunnel) {
    Write-Host "  Live App  : $LiveWorkerUrl" -ForegroundColor Magenta
}
Write-Host "  Mode      : $modeLabel" -ForegroundColor Yellow
Write-Host "  Press Ctrl+C to stop all processes cleanly." -ForegroundColor DarkGray
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host ""

$backendProc = $null
$reusedBackend = $false
$frontendProc = $null
$tunnelProc = $null
$tunnelOutLog = $null
$tunnelErrLog = $null

try {
    $existingListener = Get-PortListenerInfo -TargetPort $Port
    if ($existingListener) {
        $isOwnBackend = ($existingListener.CommandLine -like "*yt-transcript*uvicorn*") -and (Test-BackendHealth -TargetPort $Port)
        if ($isOwnBackend) {
            $reusedBackend = $true
            Write-Host "[backend]  Reusing already-running Verbatim FastAPI server on http://127.0.0.1:$Port (PID $($existingListener.PID))." -ForegroundColor Yellow
        }
        else {
            throw "Port $Port is already in use by '$($existingListener.Name)' (PID $($existingListener.PID)). Stop it or pass -Port 8001."
        }
    }
    else {
        Write-Host "[backend]  Starting FastAPI on http://127.0.0.1:$Port ..." -ForegroundColor Gray
        $backendProc = Start-Process -FilePath $UvicornExe `
            -ArgumentList "main:app", "--host", "127.0.0.1", "--port", "$Port" `
            -WorkingDirectory $BackendDir `
            -NoNewWindow `
            -PassThru
    }

    if (-not $BackendOnly) {
        Write-Host "[frontend] Starting Next.js ($npmCmd) on http://localhost:3000 ..." -ForegroundColor Gray
        $frontendProc = Start-Process -FilePath "cmd.exe" `
            -ArgumentList "/c", "npm run $npmCmd" `
            -WorkingDirectory $FrontendDir `
            -NoNewWindow `
            -PassThru
    }

    if ($Tunnel) {
        if (-not $reusedBackend) {
            Write-Host "[backend]  Waiting for FastAPI health check..." -ForegroundColor Gray
            if (-not (Wait-ForBackendHealth -TargetPort $Port -Process $backendProc -TimeoutSeconds 20)) {
                if ($backendProc -and $backendProc.HasExited) {
                    throw "FastAPI exited prematurely with code $($backendProc.ExitCode)."
                }
                Write-Warning "[backend]  FastAPI did not respond to /api/health within 20s; continuing tunnel startup anyway."
            }
        }

        $logStamp = [Guid]::NewGuid().ToString("N").Substring(0, 8)
        $tunnelOutLog = Join-Path $env:TEMP "yt-transcript-tunnel-$logStamp.out.log"
        $tunnelErrLog = Join-Path $env:TEMP "yt-transcript-tunnel-$logStamp.err.log"

        Write-Host "[tunnel]   Starting Cloudflare Quick Tunnel -> http://127.0.0.1:$Port ..." -ForegroundColor Gray
        $tunnelProc = Start-Process -FilePath $CloudflaredExe `
            -ArgumentList "tunnel", "--url", "http://127.0.0.1:$Port", "--no-autoupdate" `
            -WorkingDirectory $RootDir `
            -RedirectStandardOutput $tunnelOutLog `
            -RedirectStandardError $tunnelErrLog `
            -WindowStyle Hidden `
            -PassThru

        $tunnelUrl = Wait-ForTunnelUrl -LogFiles @($tunnelErrLog, $tunnelOutLog) -Process $tunnelProc -TimeoutSeconds 30
        if (-not $tunnelUrl) {
            Write-Warning "[tunnel]   Could not detect trycloudflare.com URL within 30s."
            if (Test-Path $tunnelErrLog) {
                Get-Content -Path $tunnelErrLog -Tail 15 | ForEach-Object {
                    Write-Host "           $_" -ForegroundColor DarkYellow
                }
            }
            throw "Cloudflare Tunnel failed to initialize."
        }

        Write-Host "[tunnel]   Tunnel active: $tunnelUrl" -ForegroundColor Green

        if (-not $SkipWorkerSync) {
            $synced = Sync-WorkerBackendOrigin -OriginUrl $tunnelUrl -WorkingDir $RootDir
            if ($synced) {
                Write-Host ""
                Write-Host "==========================================================" -ForegroundColor Green
                Write-Host "  READY! Open on any device: $LiveWorkerUrl" -ForegroundColor Green
                Write-Host "  Tunnel Origin            : $tunnelUrl" -ForegroundColor Cyan
                Write-Host "  Local GPU Whisper AI     : ENABLED via tunnel" -ForegroundColor Green
                Write-Host "==========================================================" -ForegroundColor Green
                Write-Host ""
            }
        }
        else {
            Write-Host "[tunnel]   Skipped Worker secret sync (-SkipWorkerSync)." -ForegroundColor Yellow
            Write-Host "           Run manually: echo $tunnelUrl | npx wrangler secret put BACKEND_ORIGIN" -ForegroundColor DarkGray
        }
    }

    while ($true) {
        if ($backendProc -and $backendProc.HasExited) {
            Write-Warning "[backend] FastAPI process exited with code $($backendProc.ExitCode)."
            break
        }
        if ($frontendProc -and $frontendProc.HasExited) {
            Write-Warning "[frontend] Next.js process exited with code $($frontendProc.ExitCode)."
            break
        }
        if ($tunnelProc -and $tunnelProc.HasExited) {
            Write-Warning "[tunnel] cloudflared process exited with code $($tunnelProc.ExitCode)."
            break
        }
        Start-Sleep -Milliseconds 500
    }
}
finally {
    Write-Host ""
    Write-Host "Stopping servers..." -ForegroundColor Yellow

    if ($tunnelProc -and -not $tunnelProc.HasExited) {
        & taskkill.exe /PID $tunnelProc.Id /T /F 2>$null | Out-Null
    }
    if ($frontendProc -and -not $frontendProc.HasExited) {
        # Kill entire process tree spawned by cmd.exe / npm
        & taskkill.exe /PID $frontendProc.Id /T /F 2>$null | Out-Null
    }
    if ($backendProc -and -not $backendProc.HasExited) {
        & taskkill.exe /PID $backendProc.Id /T /F 2>$null | Out-Null
    }

    foreach ($logFile in @($tunnelOutLog, $tunnelErrLog)) {
        if ($logFile -and (Test-Path $logFile)) {
            Remove-Item -Path $logFile -Force -ErrorAction SilentlyContinue
        }
    }

    Write-Host "All servers stopped." -ForegroundColor Green
}
