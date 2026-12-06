@echo off
setlocal
cd /d "%~dp0"
title SkillPath LK

echo ============================================
echo   SkillPath LK - starting
echo ============================================
docker info >nul 2>&1
if errorlevel 1 goto nodocker

rem First run on a fresh copy: create backend\.env from the template (an existing .env is never overwritten)
if not exist "backend\.env" if exist "backend\.env.example" (
  copy "backend\.env.example" "backend\.env" >nul
  echo Created backend\.env from the template. Add your GITHUB_TOKEN there if you want more GitHub scans.
)

echo The first start downloads about 2 GB and can take 5-15 minutes. Later starts take under a minute.
docker compose up -d --build
if errorlevel 1 goto failed

echo.
echo Waiting for the API...
set /a tries=0
:waitapi
set /a tries+=1
curl -s -o nul -f http://localhost:8000/api/health
if not errorlevel 1 goto waitweb
if %tries% geq 120 goto slow
timeout /t 5 /nobreak >nul
goto waitapi

:waitweb
echo Waiting for the web app...
set /a tries=0
:waitweb2
set /a tries+=1
curl -s -o nul -f http://localhost:5173
if not errorlevel 1 goto ready
if %tries% geq 120 goto slow
timeout /t 5 /nobreak >nul
goto waitweb2

:ready
echo.
curl -s http://localhost:8000/api/health
echo.
echo.
echo ============================================
echo   SkillPath LK is running
echo ============================================
echo   App ............ http://localhost:5173
echo   OTP e-mails .... http://localhost:8025   (Mailpit)
echo   API docs ....... http://localhost:8000/docs
echo   Neo4j Browser .. http://localhost:7474   (user neo4j / password skillpath-dev)
echo.
echo   Demo sign-ins: demo.nimal@sjp.ac.lk (student), demo.cgu@sjp.ac.lk (CGU),
echo                  demo.itadmin@sjp.ac.lk (IT admin). Codes arrive in Mailpit.
echo.
echo   Stop with stop.bat. Your data stays until you run clean-all.bat.
start "" http://localhost:5173
start "" http://localhost:8025
pause
exit /b 0

:nodocker
echo Docker Desktop is not running.
echo Open Docker Desktop, wait until it shows "Engine running", then run start.bat again.
pause
exit /b 1

:failed
echo Docker could not build or start the containers. Run logs.bat and send the logs.txt file to Claude.
pause
exit /b 1

:slow
echo It is taking longer than expected. Run logs.bat and send the logs.txt file to Claude.
pause
exit /b 1
