@echo off
setlocal
cd /d "%~dp0"
start "" "%~dp0work\map-extraction\blender\blender-4.5.9-windows-x64\blender.exe" "%~dp0work\map-extraction\ascent-textured-web.blend"
