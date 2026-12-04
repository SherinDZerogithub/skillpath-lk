@echo off
cd /d "%~dp0"
echo Collecting logs into logs.txt ...
docker compose ps > logs.txt 2>&1
docker compose logs --no-color --tail 300 backend frontend neo4j postgres >> logs.txt 2>&1
echo Done. Send logs.txt to Claude. It contains no passwords except the local demo ones.
start "" notepad logs.txt
