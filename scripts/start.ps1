# Opens OMIRA DATA. If it is already running, this only opens the window.
param([switch]$NoWindow)
$data = Join-Path $env:USERPROFILE 'OMIRA DATA Files'; $run = Join-Path $data 'runtime'; $logs = Join-Path $data 'logs'; $url = 'http://127.0.0.1:4780'
function Test-App { try { return (Invoke-WebRequest "$url/api/session" -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200 } catch { return $false } }
function Show-Problem($text) { if ($NoWindow) { Write-Warning $text } else { Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.MessageBox]::Show($text, 'OMIRA DATA') } }
if (-not (Test-App)) {
  if (-not (Test-Path "$run\web\dist\index.html")) { Show-Problem 'OMIRA DATA is not set up yet. Run scripts\setup.ps1 first.'; exit 1 }
  New-Item -ItemType Directory -Force $logs | Out-Null
  # Settings meant for other programs on this computer are not passed on.
  foreach ($k in 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'NODE_OPTIONS', 'NODE_ENV', 'OMIRA_DATA', 'PORT', 'PUBLIC_URL', 'TRUST_PROXY', 'LLAMA_MODEL', 'EMBED_MODEL', 'SETUP_CODE') { Remove-Item "Env:$k" -ErrorAction SilentlyContinue }
  # While the internet link is open (see online.ps1), the app answers on that address as well.
  $state = Join-Path $data 'online.json'
  if (Test-Path $state) { $o = Get-Content $state -Raw | ConvertFrom-Json; $c = Get-CimInstance Win32_Process -Filter "ProcessId=$($o.process)"; if ($c -and $c.Name -eq 'cloudflared.exe') { $env:PUBLIC_URL = $o.url; $env:TRUST_PROXY = '1' } else { Remove-Item $state } }
  $p = Start-Process node -ArgumentList 'scripts/run.ts' -WorkingDirectory $run -WindowStyle Hidden -PassThru
  for ($i = 0; $i -lt 80 -and -not (Test-App); $i++) { if ($p.HasExited) { break }; Start-Sleep -Milliseconds 500 }
  if (-not (Test-App)) { Show-Problem "OMIRA DATA did not start. The reason is at the end of $logs\app.log"; exit 1 }
}
if (-not $NoWindow) { $edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"; if (Test-Path $edge) { Start-Process $edge "--app=$url" } else { Start-Process $url } }
