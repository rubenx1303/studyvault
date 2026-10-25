@echo off
rem Servidor de StudyVault para la tarea de inicio de sesión: compila la web (la que ve el móvil) y arranca la app.
cd /d "%~dp0.."
call npm run build > "%LOCALAPPDATA%\StudyVault\servidor.log" 2>&1
call npm run dev >> "%LOCALAPPDATA%\StudyVault\servidor.log" 2>&1
