@echo off
REM Убрать переводчик, вернуть Discord как было.
cd /d "%~dp0"
node install.js uninstall
echo.
pause
