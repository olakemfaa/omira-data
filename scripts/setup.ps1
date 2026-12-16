# First-time setup, and every update after that. Run it again whenever the program changes. Your records are never touched.
$ErrorActionPreference = 'Stop'
$src = Split-Path $PSScriptRoot -Parent; $data = Join-Path $env:USERPROFILE 'OMIRA DATA Files'; $run = Join-Path $data 'runtime'
if (-not (Get-Command node -ErrorAction SilentlyContinue) -or [int]((& node --version).TrimStart('v').Split('.')[0]) -lt 24) { throw 'Node.js 24 or newer is needed. Get it from https://nodejs.org and run this again.' }
Write-Host '1 of 4  Closing OMIRA DATA if it is open'; & "$PSScriptRoot\stop.ps1" -Quiet
Write-Host '2 of 4  Copying the program'; & "$PSScriptRoot\sync.ps1"
Push-Location $run
try {
  $lock = (Get-FileHash package-lock.json -Algorithm SHA256).Hash; $mark = Join-Path $run 'node_modules\.omira-lock'
  if (-not (Test-Path $mark) -or (Get-Content $mark) -ne $lock) { Write-Host '3 of 4  Installing the exact versions it was tested with'; & npm ci --no-fund --no-audit; if ($LASTEXITCODE) { throw 'Installing failed. Check the internet connection and run this again.' }; Set-Content $mark $lock -Encoding ascii } else { Write-Host '3 of 4  Parts are already up to date' }
  Write-Host '4 of 4  Building the screens'; & node node_modules\vite\bin\vite.js build web --logLevel error; if ($LASTEXITCODE) { throw 'Building the screens failed.' }
} finally { Pop-Location }
$ico = Join-Path $data 'omira.ico'; if (Test-Path "$src\brand\omira.ico") { Copy-Item "$src\brand\omira.ico" $ico -Force }
$link = Join-Path ([Environment]::GetFolderPath('Desktop')) 'OMIRA DATA.lnk'; $s = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
$s.TargetPath = "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe"; $s.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSScriptRoot\start.ps1`""; $s.WorkingDirectory = $src; $s.WindowStyle = 7; if (Test-Path $ico) { $s.IconLocation = $ico }; $s.Description = 'Open OMIRA DATA'; $s.Save()
Write-Host 'Ready. Open it with the "OMIRA DATA" shortcut on the desktop.'
