@echo off
cd /d "%~dp0"
echo WARNING: this deletes ALL SkillPath LK databases (users, profiles, listings) on this PC.
set /p ok=Type DELETE to continue: 
if not "%ok%"=="DELETE" (
  echo Cancelled.
  pause
  exit /b 0
)
docker compose down -v
echo All containers and databases removed. start.bat creates fresh ones.
pause
