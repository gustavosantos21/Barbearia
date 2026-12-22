@echo off
setlocal
title Barbearia Santos - copia de teste
cd /d "%~dp0"
if not exist "scripts\local.mjs" goto extract
set "NODE_USE_SYSTEM_CA=1"
set "NAME=node-v22.23.5-win-x64"
set "SUM=4a191082e9706866830379d577d2cc8a50c776fcd9436a8d061b063ed0d9a0e3"
if exist ".local\pronto" goto run
echo Baixando o Node, que roda o site. So na primeira vez...
if not exist ".local" mkdir ".local"
curl.exe -fL -o ".local\node.zip" "https://nodejs.org/dist/v22.23.5/%NAME%.zip"
if errorlevel 1 goto failed
certutil -hashfile ".local\node.zip" SHA256 | findstr /i "%SUM%" >nul
if errorlevel 1 goto failed
tar.exe -xf ".local\node.zip" -C ".local"
if errorlevel 1 goto failed
del ".local\node.zip"
echo ok>".local\pronto"
:run
".local\%NAME%\node.exe" "scripts\local.mjs" %*
pause
exit /b
:extract
echo Primeiro extraia o arquivo baixado: botao direito, Extrair tudo.
pause
exit /b 1
:failed
echo Nao consegui baixar o Node. Confira a internet ou o bloqueio da rede e tente de novo.
pause
exit /b 1
