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

.PARAMETER AutoRestart
    Keep running resiliently in the background: wait for internet on boot, and
    automatically restart FastAPI or cloudflared (re-syncing BACKEND_ORIGIN) if
    either process drops after sleep/network changes.

.PARAMETER LogFile
    Optional path to append timestamped status logs (used by autostart.ps1).

.PARAMETER Port
    Local port for FastAPI backend (default: 8000).
#>
[CmdletBinding()]
param(
    [switch]$Prod,
    [switch]$Tunnel,
    [switch]$BackendOnly,
    [switch]$SkipWorkerSync,
    [switch]$AutoRestart,
    [string]$LogFile = "",
    [int]$Port = 8000
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $RootDir "backend"
$FrontendDir = Join-Path $RootDir "frontend"
$UvicornExe = Join-Path $BackendDir ".venv\Scripts\uvicorn.exe"
$NodeModules = Join-Path $FrontendDir "node_modules"
$LiveWorkerUrl = "https://yt-transcript.ext-ompe.workers.dev"

function Write-StudioLog {
    param(
        [string]$Message,
        [ConsoleColor]$Color = [ConsoleColor]::Gray
    )
    Write-Host $Message -ForegroundColor $Color
    if ($LogFile) {
        try {
            $logDir = Split-Path -Parent $LogFile
            if ($logDir -and -not (Test-Path $logDir)) {
                New-Item -ItemType Directory -Path $logDir -Force | Out-Null
            }
            if ((Test-Path $LogFile) -and ((Get-Item $LogFile).Length -gt 524288)) {
                $tail = Get-Content -Path $LogFile -Tail 200 -ErrorAction SilentlyContinue
                Set-Content -Path $LogFile -Value $tail -Encoding UTF8
            }
            $stamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
            Add-Content -Path $LogFile -Value "[$stamp] $Message" -Encoding UTF8
        }
        catch {
            # Ignore file lock/logging errors so runner never crashes
        }
    }
}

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

function Wait-ForInternet {
    param(
        [int]$TimeoutSeconds = 120
    )
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    $notified = $false
    while ((Get-Date) -lt $deadline) {
        try {
            $resp = Invoke-WebRequest -Uri "https://api.cloudflare.com/client/v4/ips" -TimeoutSec 4 -UseBasicParsing -ErrorAction Stop
            if ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 500) {
                return $true
            }
        }
        catch {
            if (-not $notified) {
                Write-StudioLog "[tunnel]   Waiting for internet connection..." Yellow
                $notified = $true
            }
            Start-Sleep -Seconds 3
        }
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
        Write-StudioLog "[tunnel]   'npx' not found; cannot auto-sync BACKEND_ORIGIN to Cloudflare Worker." Yellow
        return $false
    }

    Write-StudioLog "[tunnel]   Syncing BACKEND_ORIGIN to Cloudflare Worker..." Cyan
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
            Write-StudioLog "[tunnel]   Cloudflare Worker BACKEND_ORIGIN updated!" Green
            return $true
        }
        Write-StudioLog "[tunnel]   Failed to sync BACKEND_ORIGIN (exit code $exitCode)." Yellow
        $output | ForEach-Object { Write-StudioLog "           $_" DarkYellow }
        return $false
    }
    finally {
        Pop-Location
    }
}

function Start-LocalBackend {
    param(
        [int]$TargetPort
    )
    $existingListener = Get-PortListenerInfo -TargetPort $TargetPort
    if ($existingListener) {
        $isOwnBackend = ($existingListener.CommandLine -like "*yt-transcript*uvicorn*") -and (Test-BackendHealth -TargetPort $TargetPort)
        if ($isOwnBackend) {
            Write-StudioLog "[backend]  Reusing already-running Verbatim FastAPI server on http://127.0.0.1:$TargetPort (PID $($existingListener.PID))." Yellow
            return @{ Process = $null; Reused = $true }
        }
        throw "Port $TargetPort is already in use by '$($existingListener.Name)' (PID $($existingListener.PID)). Stop it or pass -Port 8001."
    }

    Write-StudioLog "[backend]  Starting FastAPI on http://127.0.0.1:$TargetPort ..." Gray
    $proc = Start-Process -FilePath $UvicornExe `
        -ArgumentList "main:app", "--host", "127.0.0.1", "--port", "$TargetPort" `
        -WorkingDirectory $BackendDir `
        -WindowStyle Hidden `
        -PassThru

    Write-StudioLog "[backend]  Waiting for FastAPI health check..." Gray
    if (-not (Wait-ForBackendHealth -TargetPort $TargetPort -Process $proc -TimeoutSeconds 20)) {
        if ($proc.HasExited) {
            throw "FastAPI exited prematurely with code $($proc.ExitCode)."
        }
        Write-StudioLog "[backend]  FastAPI did not respond to /api/health within 20s; continuing anyway." Yellow
    }

    return @{ Process = $proc; Reused = $false }
}

function Start-CloudflareQuickTunnel {
    param(
        [string]$ExePath,
        [int]$TargetPort,
        [string]$WorkingDir,
        [switch]$NoSync
    )
    if (-not (Wait-ForInternet -TimeoutSeconds 120)) {
        throw "Internet connection unavailable after waiting 120s."
    }

    $logStamp = [Guid]::NewGuid().ToString("N").Substring(0, 8)
    $outLog = Join-Path $env:TEMP "yt-transcript-tunnel-$logStamp.out.log"
    $errLog = Join-Path $env:TEMP "yt-transcript-tunnel-$logStamp.err.log"

    Write-StudioLog "[tunnel]   Starting Cloudflare Quick Tunnel -> http://127.0.0.1:$TargetPort ..." Gray
    $proc = Start-Process -FilePath $ExePath `
        -ArgumentList "tunnel", "--url", "http://127.0.0.1:$TargetPort", "--no-autoupdate" `
        -WorkingDirectory $WorkingDir `
        -RedirectStandardOutput $outLog `
        -RedirectStandardError $errLog `
        -WindowStyle Hidden `
        -PassThru

    $tunnelUrl = Wait-ForTunnelUrl -LogFiles @($errLog, $outLog) -Process $proc -TimeoutSeconds 30
    if (-not $tunnelUrl) {
        Write-StudioLog "[tunnel]   Could not detect trycloudflare.com URL within 30s." Yellow
        if (Test-Path $errLog) {
            Get-Content -Path $errLog -Tail 15 | ForEach-Object {
                Write-StudioLog "           $_" DarkYellow
            }
        }
        if ($proc -and -not $proc.HasExited) {
            & taskkill.exe /PID $proc.Id /T /F 2>$null | Out-Null
        }
        Remove-Item -Path $outLog, $errLog -Force -ErrorAction SilentlyContinue
        throw "Cloudflare Tunnel failed to initialize."
    }

    Write-StudioLog "[tunnel]   Tunnel active: $tunnelUrl" Green

    if (-not $NoSync) {
        $synced = Sync-WorkerBackendOrigin -OriginUrl $tunnelUrl -WorkingDir $WorkingDir
        if ($synced) {
            Write-StudioLog "" Green
            Write-StudioLog "==========================================================" Green
            Write-StudioLog "  READY! Open on any device: $LiveWorkerUrl" Green
            Write-StudioLog "  Tunnel Origin            : $tunnelUrl" Cyan
            Write-StudioLog "  Local GPU Whisper AI     : ENABLED via tunnel" Green
            Write-StudioLog "==========================================================" Green
            Write-StudioLog "" Green
        }
    }
    else {
        Write-StudioLog "[tunnel]   Skipped Worker secret sync (-SkipWorkerSync)." Yellow
        Write-StudioLog "           Run manually: echo $tunnelUrl | npx wrangler secret put BACKEND_ORIGIN" DarkGray
    }

    return @{
        Process = $proc
        Url     = $tunnelUrl
        OutLog  = $outLog
        ErrLog  = $errLog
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
if ($AutoRestart) {
    $modeLabel = "$modeLabel (AutoRestart)"
}

Write-StudioLog "" Cyan
Write-StudioLog "==========================================================" Cyan
Write-StudioLog "  Verbatim - YouTube Transcript & English Shadowing Studio" Cyan
Write-StudioLog "==========================================================" Cyan
if (-not $BackendOnly) {
    Write-StudioLog "  Local App : http://localhost:3000" Green
}
Write-StudioLog "  API Docs  : http://127.0.0.1:$Port/docs" Green
if ($Tunnel) {
    Write-StudioLog "  Live App  : $LiveWorkerUrl" Magenta
}
Write-StudioLog "  Mode      : $modeLabel" Yellow
Write-StudioLog "  Press Ctrl+C to stop all processes cleanly." DarkGray
Write-StudioLog "==========================================================" Cyan
Write-StudioLog "" Cyan

$backendProc = $null
$reusedBackend = $false
$frontendProc = $null
$tunnelProc = $null
$tunnelOutLog = $null
$tunnelErrLog = $null

try {
    $backendState = Start-LocalBackend -TargetPort $Port
    $backendProc = $backendState.Process
    $reusedBackend = $backendState.Reused

    if (-not $BackendOnly) {
        Write-StudioLog "[frontend] Starting Next.js ($npmCmd) on http://localhost:3000 ..." Gray
        $frontendProc = Start-Process -FilePath "cmd.exe" `
            -ArgumentList "/c", "npm run $npmCmd" `
            -WorkingDirectory $FrontendDir `
            -NoNewWindow `
            -PassThru
    }

    if ($Tunnel) {
        while ($true) {
            try {
                $tunnelState = Start-CloudflareQuickTunnel -ExePath $CloudflaredExe -TargetPort $Port -WorkingDir $RootDir -NoSync:$SkipWorkerSync
                $tunnelProc = $tunnelState.Process
                $tunnelOutLog = $tunnelState.OutLog
                $tunnelErrLog = $tunnelState.ErrLog
                break
            }
            catch {
                if (-not $AutoRestart) {
                    throw
                }
                Write-StudioLog "[tunnel]   Startup error: $($_.Exception.Message). Retrying in 10s..." Yellow
                Start-Sleep -Seconds 10
            }
        }
    }

    while ($true) {
        if ($backendProc -and $backendProc.HasExited) {
            Write-StudioLog "[backend]  FastAPI process exited with code $($backendProc.ExitCode)." Yellow
            if (-not $AutoRestart) {
                break
            }
            Start-Sleep -Seconds 3
            try {
                $backendState = Start-LocalBackend -TargetPort $Port
                $backendProc = $backendState.Process
                $reusedBackend = $backendState.Reused
            }
            catch {
                Write-StudioLog "[backend]  Restart failed: $($_.Exception.Message). Retrying in 5s..." Yellow
                Start-Sleep -Seconds 5
            }
        }

        if ($frontendProc -and $frontendProc.HasExited) {
            Write-StudioLog "[frontend] Next.js process exited with code $($frontendProc.ExitCode)." Yellow
            break
        }

        if ($tunnelProc -and $tunnelProc.HasExited) {
            Write-StudioLog "[tunnel]   cloudflared process exited with code $($tunnelProc.ExitCode)." Yellow
            foreach ($logFile in @($tunnelOutLog, $tunnelErrLog)) {
                if ($logFile -and (Test-Path $logFile)) {
                    Remove-Item -Path $logFile -Force -ErrorAction SilentlyContinue
                }
            }
            $tunnelProc = $null
            $tunnelOutLog = $null
            $tunnelErrLog = $null

            if (-not $AutoRestart) {
                break
            }

            Start-Sleep -Seconds 5
            try {
                $tunnelState = Start-CloudflareQuickTunnel -ExePath $CloudflaredExe -TargetPort $Port -WorkingDir $RootDir -NoSync:$SkipWorkerSync
                $tunnelProc = $tunnelState.Process
                $tunnelOutLog = $tunnelState.OutLog
                $tunnelErrLog = $tunnelState.ErrLog
            }
            catch {
                Write-StudioLog "[tunnel]   Tunnel restart failed: $($_.Exception.Message). Retrying in 10s..." Yellow
                Start-Sleep -Seconds 10
            }
        }

        Start-Sleep -Milliseconds 500
    }
}
finally {
    Write-StudioLog "" Yellow
    Write-StudioLog "Stopping servers..." Yellow

    if ($tunnelProc -and -not $tunnelProc.HasExited) {
        & taskkill.exe /PID $tunnelProc.Id /T /F 2>$null | Out-Null
    }
    if ($frontendProc -and -not $frontendProc.HasExited) {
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

    Write-StudioLog "All servers stopped." Green
}
