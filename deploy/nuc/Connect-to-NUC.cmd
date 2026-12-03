@echo off
setlocal
title DSH Workbench - SSH connection
echo Enter the SSH address for your Linux host, for example user@my-nuc.
echo Leave this window open while you use the desktop app. Ctrl+C disconnects.
echo.
powershell.exe -NoProfile -Command "$target = Read-Host 'SSH address'; if ($target -notmatch '^(?:[a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9][a-zA-Z0-9.-]*$') { Write-Error 'Enter a hostname, IPv4 address or SSH config alias, optionally preceded by user@'; exit 2 }; & ssh.exe -T -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -L 127.0.0.1:43180:127.0.0.1:3080 $target 'sh ~/.local/share/dsh-desk-host/checkout/deploy/nuc/tunnel-session.sh 43180'; exit $LASTEXITCODE"
if errorlevel 1 pause
