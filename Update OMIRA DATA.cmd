@echo off
setlocal
echo Save your work and finish calls before installing. This will close OMIRA DATA.
choice /C YN /N /M "Install the update and reopen OMIRA DATA? [Y/N] "
if not "%errorlevel%"=="1" exit /b 0
powershell.exe -NoProfile -File "%~dp0scripts\setup.ps1"
if errorlevel 1 (
  echo Installation did not finish. See the error above.
  pause
  exit /b 1
)
powershell.exe -NoProfile -File "%~dp0scripts\start.ps1"
