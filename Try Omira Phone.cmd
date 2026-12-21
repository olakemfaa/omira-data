@echo off
cd /d "%~dp0"
echo This opens a temporary copy of Omira Data. Use Open RingCentral to sign in.
echo Calls placed after sign-in are real. Close the preview window when finished.
node scripts/phone-preview.ts
if errorlevel 1 pause
