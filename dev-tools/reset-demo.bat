@echo off
cd /d "%~dp0\.."
echo This removes all DEMO records and loads fresh ones. Real records are not touched.
docker compose exec backend python -m scripts.seed_demo --wipe
docker compose exec backend python -m scripts.seed_demo
pause
