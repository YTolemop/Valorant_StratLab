@echo off
setlocal
cd /d "%~dp0"
set "TACTICAL_NODE=node"
where node >nul 2>nul
if errorlevel 1 set "TACTICAL_NODE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if not exist "node_modules\tsx\dist\cli.mjs" (
  echo Please install dependencies first: pnpm install
  pause
  exit /b 1
)
if not exist "dist\index.html" (
  echo Please build first: pnpm build
  pause
  exit /b 1
)
echo Tactical Lab: http://127.0.0.1:8780/
echo Keep this window open. Press Ctrl+C to stop.
"%TACTICAL_NODE%" "node_modules\tsx\dist\cli.mjs" "server\index.ts" --prod
pause
