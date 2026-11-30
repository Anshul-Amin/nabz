@echo off
title Nabz
cd /d "%~dp0"
echo.
echo  Starting Nabz...
docker info >nul 2>&1
if %errorlevel%==0 (
  echo  Docker is running. Building and starting Nabz - first time takes 1-2 minutes.
  docker compose up --build -d
  timeout /t 4 >nul
  start "" http://localhost:3000
  echo.
  echo  Nabz is running at http://localhost:3000  - open it in Google Chrome.
  echo  To stop it later, run: docker compose down
  pause
  exit /b
)
where node >nul 2>&1
if %errorlevel%==0 (
  echo  Docker Desktop is not running, so starting Nabz with Node.js instead.
  call npm install
  start "" http://localhost:3000
  node server.js
  exit /b
)
echo  Please open Docker Desktop, wait until it says "Engine running", then double-click this file again.
pause
