@echo off
cd /d "%~dp0"
docker compose stop
echo SkillPath LK stopped. Your data is kept. Start again with start.bat.
pause
