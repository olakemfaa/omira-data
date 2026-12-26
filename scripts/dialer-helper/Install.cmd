@echo off
setlocal
cd /d "%~dp0"
set "compiler=%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319"
set "dest=%LocalAppData%\Omira Data\Dialer Helper"
if not exist "%compiler%\csc.exe" goto failed
if not exist "%dest%\" mkdir "%dest%" || goto failed
"%compiler%\csc.exe" /nologo /target:winexe /optimize+ /reference:"%compiler%\WPF\UIAutomationClient.dll" /reference:"%compiler%\WPF\UIAutomationTypes.dll" /reference:"%compiler%\WPF\WindowsBase.dll" /out:"%dest%\Omira Dialer Helper.exe" Focus.cs Tray.cs
if errorlevel 1 goto failed
start "" "%dest%\Omira Dialer Helper.exe" --install
echo Open the Omira Dialer Helper tray menu to run a no-call check or enable Start when I sign in.
exit /b 0
:failed
echo Setup failed. Extract the complete ZIP first, exit any older copy and check for 64-bit Windows with .NET Framework 4.8.
pause
exit /b 1
