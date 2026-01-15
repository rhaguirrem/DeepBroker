Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Runs the BUY phase once per NY trading day when NY time hits 09:31.
# Intended to be invoked frequently (e.g., every 1 minute) by Task Scheduler.

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$logsDir = Join-Path $repoRoot 'logs'
New-Item -ItemType Directory -Force -Path $logsDir | Out-Null

function Get-NyNow {
  try {
    $tz = [System.TimeZoneInfo]::FindSystemTimeZoneById('Eastern Standard Time')
  } catch {
    # Fallback id on some environments
    $tz = [System.TimeZoneInfo]::FindSystemTimeZoneById('America/New_York')
  }
  return [System.TimeZoneInfo]::ConvertTime([DateTimeOffset]::Now, $tz)
}

$nyNow = Get-NyNow

# Weekdays only in NY time
if ($nyNow.DayOfWeek -eq [DayOfWeek]::Saturday -or $nyNow.DayOfWeek -eq [DayOfWeek]::Sunday) {
  exit 0
}

# Fire only during 09:31 (NY local time) to avoid duplicates.
if ($nyNow.Hour -ne 9 -or $nyNow.Minute -ne 31) {
  exit 0
}

$nyDate = $nyNow.ToString('yyyy-MM-dd')
$stampPath = Join-Path $logsDir ("buy-phase-ny0931_$nyDate.stamp")
if (Test-Path $stampPath) {
  exit 0
}

# Create stamp first to avoid races if Task Scheduler overlaps.
"ranAtNy=$($nyNow.ToString('o'))" | Out-File -FilePath $stampPath -Encoding ascii -Force

# Run the existing live runner in BUY mode.
& (Join-Path $repoRoot 'scripts\\run-once-live.ps1') -Phase buy
exit $LASTEXITCODE
