@echo off
title Add API Key
cd /d "%~dp0"
if not exist .env if exist .env.example copy .env.example .env >nul
if not exist .env goto zipped
echo Paste your key after ANTHROPIC_API_KEY= in the window that opens, then save and close it.
echo Afterwards, reload the artwork's page in the browser.
notepad .env
goto end

:zipped
echo Please unzip the folder first: right-click the ZIP file and choose "Extract All".
pause

:end
