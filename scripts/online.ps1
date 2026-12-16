# Puts OMIRA DATA on the internet through a free temporary Cloudflare address, or takes it off again.
#   online.ps1        goes online, or says the current link and offers to go offline
#   online.ps1 -Off   goes offline
#   -Quiet            no windows, prints the link only
param([switch]$Off, [switch]$Quiet)
$data = Join-Path $env:USERPROFILE 'OMIRA DATA Files'; $local = 'http://127.0.0.1:4780'; $state = Join-Path $data 'online.json'; $log = Join-Path $data 'logs\tunnel.log'
$exe = @((Join-Path $data 'tools\cloudflared.exe'), (Join-Path $env:USERPROFILE 'icL Design Studio Data\tools\cloudflared.exe')) | Where-Object { Test-Path $_ } | Select-Object -First 1
function Show-Note($text, $buttons = 'OK') { if ($Quiet) { Write-Host $text; return 'OK' }; Add-Type -AssemblyName System.Windows.Forms; return [string][System.Windows.Forms.MessageBox]::Show($text, 'OMIRA DATA', $buttons) }
function Get-Tunnel { if (-not (Test-Path $state)) { return $null }; $s = Get-Content $state -Raw | ConvertFrom-Json; $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($s.process)"; if ($p -and $p.Name -eq 'cloudflared.exe' -and $p.CommandLine -match '127\.0\.0\.1:4780') { return $s }; return $null }
function Restart-App { & "$PSScriptRoot\stop.ps1" -Quiet; & "$PSScriptRoot\start.ps1" -NoWindow }

$t = Get-Tunnel
if ($t -and -not $Off) {
  if (-not $Quiet) { Set-Clipboard $t.url }
  if ((Show-Note "OMIRA DATA is online. This link was copied:`n`n$($t.url)`n`nKeep it online? Choose No to go offline, and the link stops working." 'YesNo') -ne 'No') { return }
  $Off = $true
}
if ($Off) { if ($t) { Stop-Process -Id $t.process -Force -Confirm:$false }; Remove-Item $state -ErrorAction SilentlyContinue; Restart-App; [void](Show-Note 'OMIRA DATA is offline. It works on this computer only.'); return }

if (-not $exe) { [void](Show-Note "cloudflared.exe is missing from $data\tools."); exit 1 }
# Nobody else may claim the main admin account, so it has to exist before the app can be reached from outside.
& "$PSScriptRoot\start.ps1" -NoWindow
try { $site = (Invoke-RestMethod "$local/api/session" -TimeoutSec 10).site } catch { [void](Show-Note 'OMIRA DATA is not running.'); exit 1 }
if ($site.setup) { [void](Show-Note 'Create your main admin account first. Open OMIRA DATA on this computer, then go online.'); exit 1 }
New-Item -ItemType Directory -Force (Split-Path $log) | Out-Null; Remove-Item $log -ErrorAction SilentlyContinue
$p = Start-Process $exe -ArgumentList 'tunnel', '--no-autoupdate', '--url', $local, '--logfile', "`"$log`"" -WindowStyle Hidden -PassThru
$url = $null; for ($i = 0; $i -lt 80 -and -not $url -and -not $p.HasExited; $i++) { Start-Sleep -Milliseconds 500; if (Test-Path $log) { $m = Select-String -Path $log -Pattern 'https://[a-z0-9]+(-[a-z0-9]+)+\.trycloudflare\.com' | Select-Object -First 1; if ($m) { $url = $m.Matches[0].Value } } }
if (-not $url) { if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force -Confirm:$false }; [void](Show-Note "Cloudflare did not give an address. Check the internet connection and try again. Details are in $log"); exit 1 }
[IO.File]::WriteAllText($state, (@{ url = $url; process = $p.Id; since = (Get-Date).ToString('s') } | ConvertTo-Json))
Restart-App
# A new address takes a minute or two to spread. Asking a public directory first keeps this computer from remembering that it was missing.
$name = ([uri]$url).Host; $ready = $false
for ($i = 0; $i -lt 40 -and -not $ready; $i++) { if (Resolve-DnsName $name -Server 1.1.1.1 -Type A -ErrorAction SilentlyContinue) { try { $ready = (Invoke-WebRequest "$url/api/session" -UseBasicParsing -TimeoutSec 10).StatusCode -eq 200 } catch { Clear-DnsClientCache } }; if (-not $ready) { Start-Sleep 5 } }
$late = if ($ready) { '' } else { "`n`nIt is not answering yet. Give it a few minutes before sending it." }
if ($Quiet) { Write-Host $url; return }
Set-Clipboard $url
[void](Show-Note "OMIRA DATA is online. This link was copied, ready to send:`n`n$url`n`nJob applications: $url/apply`nAsk for an account: $url/request`n`nIt works while this computer is on, awake and connected. It changes each time you go online.$late")
