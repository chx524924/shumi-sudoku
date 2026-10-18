@echo off
REM ShuMi start script - runs: node site/server.js (port 4000)
cd /d "%~dp0"
set "NODE_EXE=C:\Users\ASUS\.workbuddy\binaries\node\versions\22.22.2-3\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"
echo Starting ShuMi backend at http://localhost:4000 ...
"%NODE_EXE%" site/server.js
pause
