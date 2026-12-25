@echo off
title The Other Room
cd /d "%~dp0"
if not exist package.json goto zipped

rem A freshly installed Node.js is not on this window's path yet, so look in its usual folder too.
set "PATH=%ProgramFiles%\nodejs;%PATH%"
set "TRIED="

:check
where node >nul 2>nul
if errorlevel 1 goto neednode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=12)||(a===20&&b>=19)?0:1)"
if errorlevel 1 goto neednode

if exist node_modules\.ready goto run
echo.
echo First start: this needs three free code libraries (three, vite, @anthropic-ai/sdk).
echo They go into this folder only, about 110 MB, and nothing else on your laptop changes.
choice /c YN /m "Download them now"
if errorlevel 2 goto end
call npm ci --no-audit --no-fund
if errorlevel 1 goto npmfailed
echo ready >node_modules\.ready

:run
echo.
node server.js --open
if errorlevel 1 goto crashed
goto end

:neednode
if defined TRIED goto manual
set "TRIED=1"
echo.
echo This artwork runs on Node.js (free, from nodejs.org). It is missing or too old on this laptop.
where winget >nul 2>nul
if errorlevel 1 goto manual
choice /c YN /m "Install the current Node.js now"
if errorlevel 2 goto manual
winget install --id OpenJS.NodeJS.LTS --exact --source winget
goto check

:manual
echo.
echo Please install the version marked LTS from the page that opens next,
echo then double-click "Start The Other Room" again.
pause
start "" https://nodejs.org/en/download
goto end

:npmfailed
echo.
echo The download did not finish. Check the internet connection and start this again.
pause
goto end

:crashed
echo.
echo The artwork stopped because of the problem shown above.
pause
goto end

:zipped
echo Please unzip the folder first: right-click the ZIP file, choose "Extract All",
echo then open the new folder and double-click "Start The Other Room" there.
pause

:end
