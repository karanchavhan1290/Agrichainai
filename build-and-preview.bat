@echo off
cd /d "%~dp0"
title AgriChain - Production Build ^& Preview
color 0A
echo ========================================================
echo    AgriChain - Production Build ^& Preview
echo ========================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js was not detected in PATH.
    echo Please install Node.js ^(v18+^) from: https://nodejs.org/
    pause
    exit /b 1
)

if not exist "node_modules\" (
    echo [INFO] First-time setup: Installing packages...
    call npm install
    if %errorlevel% neq 0 (
        echo [ERROR] Package installation failed.
        pause
        exit /b 1
    )
)

call npm run build
if %errorlevel% equ 0 (
    echo.
    echo [OK] Production build ready in /dist
    echo [OK] Open http://localhost:4173 ^(run "npm run server" separately for backend^)
    call npm run preview
) else (
    echo [ERROR] Production build encountered an issue.
)
pause
