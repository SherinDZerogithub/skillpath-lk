#!/bin/sh
# Mac/Linux equivalent of start.bat
cd "$(dirname "$0")"
docker info >/dev/null 2>&1 || { echo "Start Docker first."; exit 1; }
# First run on a fresh copy: create backend/.env from the template (never overwrites)
[ -f backend/.env ] || { [ -f backend/.env.example ] && cp backend/.env.example backend/.env && echo "Created backend/.env from the template."; }
docker compose up -d --build || exit 1
printf "Waiting for the API"; until curl -sf -o /dev/null http://localhost:18000/api/health; do printf "."; sleep 5; done
printf "\nWaiting for the web app"; until curl -sf -o /dev/null http://localhost:5173; do printf "."; sleep 5; done
echo; curl -s http://localhost:18000/api/health; echo
echo "App: http://localhost:5173 | OTP e-mails: http://localhost:18025 | API: http://localhost:18000/docs | Neo4j: http://localhost:7474"
