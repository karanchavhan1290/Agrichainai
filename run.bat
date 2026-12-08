@echo off
cd /d "%~dp0"
title AgriChain - Cold-Storage & Transit Monitoring System
color 0A
echo ========================================================
echo    AgriChain - Cold-Storage ^& Transit Monitoring System
echo    Real-Time Agricultural Storage ^& Transport Intelligence
echo ========================================================
echo.

:: 1. Check if Node.js is installed
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js was not detected in PATH.
    echo Please install Node.js ^(v18+^) from: https://nodejs.org/
    echo.
    echo After installing Node.js, reopen a terminal or double-click run.bat again.
    pause
    exit /b 1
)

:: 2. Check if node_modules exists, install if missing
if not exist "node_modules\" (
    echo [INFO] First-time setup: Installing packages...
    call npm install
    if %errorlevel% neq 0 (
        echo [ERROR] Package installation failed. Check internet connection and retry.
        pause
        exit /b 1
    )
)

:: 3. Start full-stack Express + Vite app
echo.
echo [OK] Launching AgriChain at http://127.0.0.1:5173 ...
echo [OK] Backend API running on http://127.0.0.1:3001
echo Press Ctrl + C to stop the server.
echo.
call npm run dev
pause
