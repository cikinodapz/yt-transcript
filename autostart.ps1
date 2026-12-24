<#
.SYNOPSIS
    Manage Windows Auto-Start for Verbatim YouTube Transcript Backend + Cloudflare Tunnel.

.DESCRIPTION
    Registers a silent Windows Scheduled Task (runs at user login with no console flash,
    works on battery, auto-restarts after sleep/network reconnect) so
    https://yt-transcript.ext-ompe.workers.dev connects to your local FastAPI + GPU Whisper AI
    automatically whenever your laptop turns on.

.EXAMPLE
    .\autostart.ps1 -Install
    .\autostart.ps1 -Status
    .\autostart.ps1 -Uninstall
#>
[CmdletBinding()]
param(
    [switch]$Install,
    [switch]$Uninstall,
    [switch]$Status,
    [int]$Port = 8000
)

$ErrorActionPreference = "Stop"

$TaskName = "VerbatimYTTranscriptTunnel"
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$StartScript = Join-Path $RootDir "start.ps1"
$StateDir = Join-Path $env:LOCALAPPDATA "yt-transcript"
$LogFile = Join-Path $StateDir "tunnel-autostart.log"
$VbsLauncher = Join-Path $StateDir "launch-tunnel.vbs"
$LiveWorkerUrl = "https://yt-transcript.ext-ompe.workers.dev"

if (-not $Install -and -not $Uninstall -and -not $Status) {
    $Status = $true
}

function Stop-VerbatimTunnelProcesses {
    $targets = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
        ($_.Name -match "^powershell" -and $_.CommandLine -like "*yt-transcript*start.ps1*-Tunnel*") -or
        ($_.Name -match "^cloudflared" -and $_.CommandLine -like "*127.0.0.1:$Port*") -or
        ($_.Name -match "^python" -and $_.CommandLine -like "*yt-transcript*uvicorn*")
    }
    foreach ($proc in $targets) {
        & taskkill.exe /PID $proc.ProcessId /T /F 2>$null | Out-Null
    }
}

if ($Uninstall) {
    $existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($existing) {
        Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Write-Host "[autostart] Removed Scheduled Task '$TaskName'." -ForegroundColor Green
    }
    else {
        Write-Host "[autostart] Scheduled Task '$TaskName' was not installed." -ForegroundColor Yellow
    }

    Stop-VerbatimTunnelProcesses

    if (Test-Path $VbsLauncher) {
        Remove-Item -Path $VbsLauncher -Force -ErrorAction SilentlyContinue
    }
    Write-Host "[autostart] Auto-start disabled and background tunnel stopped." -ForegroundColor Green
    exit 0
}

if ($Install) {
    if (-not (Test-Path $StartScript)) {
        Write-Error "start.ps1 not found at '$StartScript'."
        exit 1
    }

    New-Item -ItemType Directory -Path $StateDir -Force | Out-Null

    # Stop any existing manual/previous instances cleanly before registering
    $existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($existing) {
        Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    }
    Stop-VerbatimTunnelProcesses
    Start-Sleep -Milliseconds 800

    # Zero-flash VBScript wrapper (window style 0 = hidden, bWaitOnReturn = True so Task Scheduler tracks lifetime)
    $psArgs = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$StartScript`" -Tunnel -BackendOnly -AutoRestart -Port $Port -LogFile `"$LogFile`""
    $escapedCmd = ("powershell.exe $psArgs").Replace('"', '""')
    $vbsContent = @"
Set WshShell = CreateObject("WScript.Shell")
WshShell.Run "$escapedCmd", 0, True
"@
    Set-Content -Path $VbsLauncher -Value $vbsContent -Encoding ASCII

    $action = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "`"$VbsLauncher`"" -WorkingDirectory $RootDir
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
    $trigger.Delay = "PT10S"

    $settings = New-ScheduledTaskSettingsSet `
        -AllowStartIfOnBatteries `
        -DontStopIfGoingOnBatteries `
        -StartWhenAvailable `
        -MultipleInstances IgnoreNew `
        -ExecutionTimeLimit (New-TimeSpan -Seconds 0) `
        -RestartCount 3 `
        -RestartInterval (New-TimeSpan -Minutes 1)

    Register-ScheduledTask `
        -TaskName $TaskName `
        -Action $action `
        -Trigger $trigger `
        -Settings $settings `
        -Description "Auto-starts Verbatim YouTube Transcript FastAPI backend + Cloudflare Tunnel for https://yt-transcript.ext-ompe.workers.dev" `
        -Force | Out-Null

    Write-Host "[autostart] Registered Scheduled Task '$TaskName' (AtLogOn +10s, silent, battery-safe)." -ForegroundColor Green
    Write-Host "[autostart] Starting task now..." -ForegroundColor Cyan
    Start-ScheduledTask -TaskName $TaskName

    # Wait up to 35s for live Cloudflare Worker to report tunnel_online=true
    $online = $false
    for ($i = 1; $i -le 18; $i++) {
        Start-Sleep -Seconds 2
        try {
            $resp = Invoke-RestMethod -Uri "$LiveWorkerUrl/api/health" -TimeoutSec 5 -ErrorAction Stop
            if ($resp.tunnel_online -eq $true) {
                $online = $true
                break
            }
        }
        catch {
            # Still starting up
        }
    }

    if ($online) {
        Write-Host ""
        Write-Host "==========================================================" -ForegroundColor Green
        Write-Host "  AUTO-START ACTIVE & LIVE!" -ForegroundColor Green
        Write-Host "  Live App  : $LiveWorkerUrl" -ForegroundColor Green
        Write-Host "  Task Name : $TaskName (runs automatically on login)" -ForegroundColor Cyan
        Write-Host "  Log File  : $LogFile" -ForegroundColor DarkGray
        Write-Host "==========================================================" -ForegroundColor Green
    }
    else {
        Write-Warning "[autostart] Task started, but live worker has not reported tunnel_online=true yet. Check log: $LogFile"
    }
    exit 0
}

if ($Status) {
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($task) {
        Write-Host "Scheduled Task : INSTALLED ($($task.State))" -ForegroundColor Green
    }
    else {
        Write-Host "Scheduled Task : NOT INSTALLED (run .\autostart.ps1 -Install)" -ForegroundColor Yellow
    }

    try {
        $localHealth = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 2 -ErrorAction Stop
        Write-Host "Local FastAPI  : ONLINE (http://127.0.0.1:$Port, status=$($localHealth.status))" -ForegroundColor Green
    }
    catch {
        Write-Host "Local FastAPI  : OFFLINE" -ForegroundColor Red
    }

    try {
        $liveHealth = Invoke-RestMethod -Uri "$LiveWorkerUrl/api/health" -TimeoutSec 5 -ErrorAction Stop
        $color = if ($liveHealth.tunnel_online) { "Green" } else { "Yellow" }
        Write-Host "Live Worker    : mode=$($liveHealth.mode), tunnel_online=$($liveHealth.tunnel_online)" -ForegroundColor $color
    }
    catch {
        Write-Host "Live Worker    : UNREACHABLE ($($_.Exception.Message))" -ForegroundColor Red
    }

    if (Test-Path $LogFile) {
        Write-Host ""
        Write-Host "Recent log ($LogFile):" -ForegroundColor Cyan
        Get-Content -Path $LogFile -Tail 12
    }
}
