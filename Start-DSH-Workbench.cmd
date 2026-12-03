@echo off
setlocal
cd /d "%~dp0"
title DSH Workbench
set "WORKBENCH_TOOLS=%LOCALAPPDATA%\DSH Workbench\build-tools"
node -e "const v=process.versions.node.split('.').map(Number);process.exit(process.arch==='x64' && ((v[0]===24 && (v[1]>22 || v[1]===22 && v[2]>=3)) || v[0]>26 || v[0]===26 && (v[1]>13 || v[1]===13 && v[2]>=1)) ? 0 : 1)" >nul 2>nul
if not errorlevel 1 goto pnpm
if exist "%WORKBENCH_TOOLS%\node-v24.22.3-win-x64\node.exe" goto usenode
echo Downloading Node.js 24.22.3 for Windows x64...
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $name='node-v24.22.3-win-x64'; $temp=Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid().ToString()); New-Item -ItemType Directory -Force $temp,$env:WORKBENCH_TOOLS | Out-Null; try { $zip=Join-Path $temp 'node.zip'; Invoke-WebRequest -UseBasicParsing -Uri ('https://nodejs.org/dist/v24.22.3/'+$name+'.zip') -OutFile $zip; if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne 'e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f') { throw 'Node archive checksum mismatch' }; Expand-Archive -Path $zip -DestinationPath $temp; Move-Item -LiteralPath (Join-Path $temp $name) -Destination (Join-Path $env:WORKBENCH_TOOLS $name) } finally { Remove-Item -Force -Recurse -LiteralPath $temp }"
if errorlevel 1 goto failed
:usenode
set "PATH=%WORKBENCH_TOOLS%\node-v24.22.3-win-x64;%PATH%"
:pnpm
if not exist "%WORKBENCH_TOOLS%\node_modules\pnpm\bin\pnpm.mjs" goto installpnpm
node -e "process.exit(require(require('node:path').join(process.env.WORKBENCH_TOOLS,'node_modules','pnpm','package.json')).version==='11.28.5'?0:1)" >nul 2>nul
if not errorlevel 1 goto launch
:installpnpm
call npm.cmd install --prefix "%WORKBENCH_TOOLS%" --ignore-scripts --no-save --no-audit --no-fund pnpm@11.28.5
if errorlevel 1 goto failed
:launch
set "PATH=%WORKBENCH_TOOLS%\node_modules\.bin;%PATH%"
node apps\desktop\companion\start-source.mjs
if not errorlevel 1 exit /b 0
:failed
echo.
echo Workbench could not start. The error appears above.
pause
exit /b 1
