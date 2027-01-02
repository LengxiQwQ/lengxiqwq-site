#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Start the dev server (LAN-accessible, auto-open localhost) with automatic replacement of existing instances.
.DESCRIPTION
    If another dev server for this project is already running, automatically stops it cleanly first,
    syncs content from ../lengxiqwq-site-content, starts Astro dev (--host), opens http://localhost:4321/
    (unless --no-open is passed), and restores template content on normal exit when still owner.
.EXAMPLE
    .\dev.ps1
#>

$ErrorActionPreference = 'Continue'

Push-Location $PSScriptRoot

$devLockPath = Join-Path $PSScriptRoot ".dev.lock"
$astroLockPath = Join-Path $PSScriptRoot ".astro\dev.json"
$targetPort = 4321

function Test-LocalTcpPort {
    param(
        [Parameter(Mandatory = $true)]
        [string]$TargetHost,
        [Parameter(Mandatory = $true)]
        [int]$Port,
        [int]$TimeoutMs = 250
    )

    $client = $null
    try {
        $ip = [System.Net.IPAddress]::Parse($TargetHost)
        $client = New-Object System.Net.Sockets.TcpClient($ip.AddressFamily)
        $async = $client.BeginConnect($ip, $Port, $null, $null)
        if (-not $async.AsyncWaitHandle.WaitOne($TimeoutMs, $false)) {
            return $false
        }
        $client.EndConnect($async)
        return $true
    }
    catch {
        return $false
    }
    finally {
        if ($null -ne $client) {
            $client.Dispose()
        }
    }
}

function Test-PortOpenDualStack {
    param([int]$Port = 4321)
    return (Test-LocalTcpPort -TargetHost "127.0.0.1" -Port $Port) -or (Test-LocalTcpPort -TargetHost "::1" -Port $Port)
}

function Write-WrapperOwnershipLock {
    param([int]$Port = 4321)
    $payload = @{
        pid        = 0
        wrapperPid = $PID
        port       = $Port
        startTime  = (Get-Date).ToUniversalTime().ToString("o")
        cwd        = $PSScriptRoot
    } | ConvertTo-Json
    try {
        Set-Content -Path $devLockPath -Value $payload -Encoding UTF8
    }
    catch {
        # Ignore transient lock write errors
    }
}

function Test-StillWrapperOwner {
    if (-not (Test-Path $devLockPath)) {
        return $true
    }
    try {
        $data = Get-Content -Path $devLockPath -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($null -ne $data.wrapperPid) {
            return ([int]$data.wrapperPid -eq $PID)
        }
        return $true
    }
    catch {
        return $true
    }
}

function Stop-ExistingProjectDevServers {
    param([int]$Port = 4321)

    $candidatePids = New-Object System.Collections.Generic.HashSet[int]
    $normalizedRoot = $PSScriptRoot.ToLowerInvariant()

    foreach ($lockFile in @($devLockPath, $astroLockPath)) {
        if (Test-Path $lockFile) {
            try {
                $data = Get-Content -Path $lockFile -Raw -Encoding UTF8 | ConvertFrom-Json
                if ($null -ne $data.port -and [int]$data.port -ge 1 -and [int]$data.port -le 65535) {
                    $Port = [int]$data.port
                }
                if ($null -ne $data.pid -and [int]$data.pid -gt 0 -and [int]$data.pid -ne $PID) {
                    [void]$candidatePids.Add([int]$data.pid)
                }
            }
            catch {
                # Ignore malformed lock files
            }
        }
    }

    try {
        $listeners = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
        foreach ($conn in $listeners) {
            if ($conn.OwningProcess -gt 0 -and $conn.OwningProcess -ne $PID) {
                [void]$candidatePids.Add([int]$conn.OwningProcess)
            }
        }
    }
    catch {
        # Ignore query errors
    }

    try {
        $procs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
            $_.ProcessId -ne $PID -and
            $_.Name -match '^node(\.exe)?$' -and
            $_.CommandLine -and
            ($_.CommandLine -match '\bastro\b' -and $_.CommandLine -match '\bdev\b') -and
            ($_.CommandLine.ToLowerInvariant().Contains($normalizedRoot) -or $_.CommandLine -match 'lengxiqwq-site')
        }
        foreach ($p in $procs) {
            [void]$candidatePids.Add([int]$p.ProcessId)
        }
    }
    catch {
        # Ignore WMI errors
    }

    # Claim ownership BEFORE stopping old server so any old dev.ps1 finally block skips reset-content
    Write-WrapperOwnershipLock -Port $Port

    # First ask Astro 7 native lock manager to stop any tracked server cleanly
    if (Test-Path $astroLockPath) {
        try {
            & pnpm exec astro dev stop 2>$null | Out-Null
        }
        catch {
            # Fall through to direct PID termination
        }
    }

    $stoppedAny = $false
    foreach ($targetPid in $candidatePids) {
        try {
            $procInfo = Get-CimInstance Win32_Process -Filter "ProcessId=$targetPid" -ErrorAction SilentlyContinue
            if ($null -eq $procInfo) { continue }
            $isNodeAstro = ($procInfo.Name -match '^node(\.exe)?$') -and ($procInfo.CommandLine -match '\bastro\b|\bvite\b')
            if (-not $isNodeAstro) { continue }

            if (-not $stoppedAny) {
                Write-Host ""
                Write-Host "  [dev] " -ForegroundColor Yellow -NoNewline
                Write-Host "Stopping existing dev server instance..."
            }
            Write-Host "  [dev] " -ForegroundColor DarkGray -NoNewline
            Write-Host "Terminating PID $targetPid..." -ForegroundColor DarkGray
            & taskkill /PID $targetPid /T /F 2>$null | Out-Null
            $stoppedAny = $true
        }
        catch {
            # Ignore already exited process
        }
    }

    if ($stoppedAny -or (Test-PortOpenDualStack -Port $Port)) {
        $deadline = (Get-Date).AddSeconds(6)
        while ((Test-PortOpenDualStack -Port $Port) -and ((Get-Date) -lt $deadline)) {
            Start-Sleep -Milliseconds 180
        }
        Start-Sleep -Milliseconds 250
    }

    if (Test-Path $astroLockPath) {
        try { Remove-Item -Path $astroLockPath -Force -ErrorAction SilentlyContinue } catch {}
    }

    if ($stoppedAny) {
        Write-Host "  [dev] " -ForegroundColor Green -NoNewline
        Write-Host "Previous dev server stopped. Starting a fresh instance..."
    }
}

$serverStarted = $false
$didSyncContent = $false

try {
    Stop-ExistingProjectDevServers -Port $targetPort

    Write-Host ""
    Write-Host "  [dev] " -ForegroundColor Cyan -NoNewline
    Write-Host "Syncing content from content repo..."
    & pnpm exec tsx scripts/sync-content.ts --for-dev
    if ($LASTEXITCODE -eq 0) {
        $didSyncContent = $true
    }
    else {
        $hasWorkingSiteConfig = Test-Path (Join-Path $PSScriptRoot "src\config\siteConfig.ts")
        if ($hasWorkingSiteConfig -and -not (Test-PortOpenDualStack -Port $targetPort)) {
            Write-Host "  [dev] " -ForegroundColor Yellow -NoNewline
            Write-Host "Content sync skipped (existing unmanifested shadow files detected); launching astro dev with current workspace files..." -ForegroundColor Yellow
        }
        else {
            Write-Host "  [dev] Content sync was aborted or failed." -ForegroundColor Yellow
            exit 1
        }
    }

    Write-Host ""
    Write-Host "  [dev] " -ForegroundColor Cyan -NoNewline
    Write-Host "Starting dev server (LAN enabled)..."
    Write-Host "  [dev] " -ForegroundColor DarkGray -NoNewline
    Write-Host "Press Ctrl+C or close the terminal to stop." -ForegroundColor DarkGray
    Write-Host ""

    $astroArgs = @("--host")
    $passThroughArgs = @($args | Where-Object { $_ -ne "--no-open" })
    if ($args -notcontains "--no-open") {
        $astroArgs += "--open"
    }

    $serverStarted = $true
    & pnpm exec astro dev @astroArgs @passThroughArgs
}
finally {
    $stillRunningInBackground = Test-PortOpenDualStack -Port $targetPort
    if ($serverStarted) {
        if ($stillRunningInBackground) {
            Write-Host "  [dev] Dev server is running in background at http://localhost:$targetPort/ (skipping exit cleanup)." -ForegroundColor Green
        }
        elseif (-not (Test-StillWrapperOwner)) {
            Write-Host ""
            Write-Host "  [dev] Replaced by a newer dev server instance; skipping cleanup." -ForegroundColor DarkGray
        }
        elseif ($didSyncContent) {
            Write-Host ""
            Write-Host "  [dev] " -ForegroundColor Yellow -NoNewline
            Write-Host "Cleaning up, resetting to clean template state..."

            Start-Sleep -Milliseconds 300

            & pnpm exec tsx scripts/reset-content.ts --force
            if ($LASTEXITCODE -eq 0) {
                Write-Host "  [dev] Done. Repo restored to clean template preset." -ForegroundColor Green
            }
            else {
                Write-Host "  [dev] Auto-reset skipped or failed." -ForegroundColor Yellow
            }
        }

        if (-not $stillRunningInBackground -and (Test-StillWrapperOwner) -and (Test-Path $devLockPath)) {
            try { Remove-Item -Path $devLockPath -Force -ErrorAction SilentlyContinue } catch {}
        }

        Pop-Location
        exit 0
    }
    if (-not $stillRunningInBackground -and (Test-StillWrapperOwner) -and (Test-Path $devLockPath)) {
        try { Remove-Item -Path $devLockPath -Force -ErrorAction SilentlyContinue } catch {}
    }
    Pop-Location
}
