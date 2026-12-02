@echo off
chcp 65001 >nul
cd /d "%~dp0"
if exist "%~dp0release-pack\ShenzhenSubwayBuilder\ShenzhenSubwayBuilder.exe" (
 start "" "%~dp0release-pack\ShenzhenSubwayBuilder\ShenzhenSubwayBuilder.exe" --no-sandbox
) else (
 call npm start
)
