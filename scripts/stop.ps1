# Closes OMIRA DATA. Work in progress is kept and carries on next time.
param([switch]$Quiet)
$file = Join-Path $env:USERPROFILE 'OMIRA DATA Files\keeper.pid'
$id = if (Test-Path $file) { (Get-Content $file -Raw).Trim() } else { '' }
$keeper = if ($id -match '^\d+$') { Get-CimInstance Win32_Process -Filter "ProcessId=$id" } else { $null }
if (-not $keeper -or $keeper.CommandLine -notmatch 'scripts[\\/]run\.ts') { if (-not $Quiet) { Write-Host 'OMIRA DATA is not running.' }; return }
# The keeper goes first, so it does not start the app again. Then the app, then the AI engines the app opened.
$app = @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$id" | Where-Object { $_.CommandLine -match 'server[\\/]main\.ts' })
$engines = @($app | ForEach-Object { Get-CimInstance Win32_Process -Filter "ParentProcessId=$($_.ProcessId)" } | Where-Object { $_.Name -in 'llama-server.exe', 'whisper-server.exe', 'python.exe' })
foreach ($p in @($keeper) + $app + $engines) { Stop-Process -Id $p.ProcessId -Force -Confirm:$false -ErrorAction SilentlyContinue }
Remove-Item $file -ErrorAction SilentlyContinue
if (-not $Quiet) { Write-Host 'OMIRA DATA is closed.' }
