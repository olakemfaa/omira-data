# Copies the app's code into the folder it runs from. Data is never touched.
$src = Split-Path $PSScriptRoot; $rt = Join-Path $env:USERPROFILE 'OMIRA DATA Files\runtime'
New-Item -ItemType Directory -Force $rt | Out-Null
foreach ($d in 'server','shared','scripts','tests','web') { robocopy (Join-Path $src $d) (Join-Path $rt $d) /MIR /XD node_modules dist /NFL /NDL /NJH /NJS /NP | Out-Null }
foreach ($f in 'package.json','package-lock.json','tsconfig.json') { Copy-Item (Join-Path $src $f) $rt -Force }
[IO.File]::WriteAllText((Join-Path $rt '.source'), $src)
$global:LASTEXITCODE = 0