@echo off
TITLE Fortis Human Resources - Local Environment Launcher
COLOR 0B

echo =========================================================
echo    FORTIS HUMAN RESOURCES - AUTOMATED LAUNCHER
echo =========================================================
echo.

:: Check for Node.js
node -v >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not installed. Please install it from https://nodejs.org/
    pause
    exit /b
)

:: Check for configuration files
if not exist ".env" (
    echo [WARNING] .env file missing. Creating a template...
    echo PORT=3000 > .env
    echo SPREADSHEET_ID=your_id_here >> .env
)

if not exist "credentials.json" (
    echo [IMPORTANT] credentials.json is missing. 
    echo Google Sheets integration will fail until you add your Service Account key.
    echo.
)

:: Install dependencies if node_modules is missing
if not exist "node_modules\" (
    echo [INFO] Installing dependencies...
    call npm install
) else (
    echo [INFO] Dependencies already installed.
)

echo.
echo [INFO] Starting Backend Server on http://localhost:3000...
:: Start the server in a new minimized or separate window
start "Fortis Backend Server" cmd /k "npm run dev"

echo [INFO] Waiting for server to initialize...
timeout /t 3 /nobreak >nul

echo [INFO] Launching Premium Landing Page...
:: Open the local server in the default browser
start http://localhost:3000

echo.
echo =========================================================
echo    SYSTEM OPERATIONAL
echo    Backend: http://localhost:3000
echo    Frontend: index.html
echo =========================================================
echo.
echo Press any key to close this launcher (Server will keep running).
pause >nul
