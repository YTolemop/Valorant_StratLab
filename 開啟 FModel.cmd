@echo off
setlocal
cd /d "%~dp0work\map-extraction\fmodel-current"
set "DOTNET_ROOT=%~dp0work\map-extraction\dotnet"
set "DOTNET_ROOT_X64=%DOTNET_ROOT%"
set "DOTNET_ROLL_FORWARD=Major"
start "" "%~dp0work\map-extraction\fmodel-current\FModel.exe"
