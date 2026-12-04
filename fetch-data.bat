@echo off
cd /d "%~dp0"
echo Downloading the open datasets for later steps into data\external ...
docker compose run --rm fetch-data
echo.
echo When it says ok for every dataset, send data\external\manifest.json to Claude.
pause
