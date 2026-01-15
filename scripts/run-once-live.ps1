param(
  [ValidateSet('sell', 'buy', 'both')]
  [string]$Phase = 'both'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
function Write-Log([string]$message) {
  if ($null -eq $message) { $message = '' }
  [System.IO.File]::AppendAllText($script:logPath, $message + "`r`n", $utf8NoBom)
}

# Repo root (this script lives in scripts/)
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$logsDir = Join-Path $repoRoot 'logs'
New-Item -ItemType Directory -Force -Path $logsDir | Out-Null

$ts = Get-Date -Format 'yyyy-MM-dd_HH-mm-ss'
$logPath = Join-Path $logsDir ("run-once-live_$ts.log")

function Resolve-NodeExe {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Path) { return $cmd.Path }

  $candidates = @(
    (Join-Path $env:ProgramFiles 'nodejs\\node.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'nodejs\\node.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\\nodejs\\node.exe')
  ) | Where-Object { $_ -and (Test-Path $_) }

  if ($candidates.Count -gt 0) { return $candidates[0] }
  throw 'node.exe not found. Install Node.js or ensure it is on PATH for the scheduled task.'
}

Write-Log "[$(Get-Date -Format o)] Starting scheduled run"
Write-Log "repoRoot=$repoRoot"

try {
  Set-Location -Path $repoRoot

  # Force live execution mode for this run.
  $env:DRY_RUN = 'false'
  $env:RUN_PHASE = $Phase

  Write-Log "RUN_PHASE=$Phase"

  $nodeExe = Resolve-NodeExe
  Write-Log "nodeExe=$nodeExe"

  # Run the one-shot job; capture both stdout+stderr to log as UTF-8 text.
  & $nodeExe (Join-Path $repoRoot 'src\\run-once.js') 2>&1 | ForEach-Object {
    Write-Log ([string]$_)
  }

  $exitCode = $LASTEXITCODE
  Write-Log "[$(Get-Date -Format o)] Finished. exitCode=$exitCode"
  exit $exitCode
} catch {
  Write-Log "[$(Get-Date -Format o)] FAILED: $($_.Exception.Message)"
  Write-Log "----"
  Write-Log ($_.ScriptStackTrace | Out-String)
  exit 1
}
