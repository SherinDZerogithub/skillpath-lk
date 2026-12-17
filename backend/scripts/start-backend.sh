#!/bin/sh
# Start-up sequence for the backend container (called by docker-compose.yml).
set -e
echo "== SkillPath LK backend: loading reference data into PostgreSQL"
python -m scripts.load_reference_data --only postgres

echo "== Loading the knowledge graph into Neo4j"
if python -m scripts.load_reference_data --only graph; then
  echo "== Neo4j knowledge graph loaded"
else
  echo "!! Neo4j load FAILED - starting with the in-memory graph instead (the error is above)."
  echo "!! The app still works; send the error to Claude to fix the Neo4j part."
  export GRAPH_BACKEND=memory
fi

if [ "$SEED_DEMO" = "true" ] && [ "$ENVIRONMENT" != "production" ]; then
  export ALLOW_DEMO_GITHUB=true
  python -m scripts.seed_demo --if-empty
  echo "== Demo data: ON"
else
  export ALLOW_DEMO_GITHUB=false
  python -m scripts.seed_demo --wipe
  echo "== Demo data: OFF (wiped)"
fi

if [ "$ENVIRONMENT" = "production" ]; then
  echo "== API starting (production, ${WEB_WORKERS:-3} workers)"
  exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers "${WEB_WORKERS:-3}" --proxy-headers --forwarded-allow-ips='*'
fi
echo "== API starting on http://localhost:8000 (docs at /docs)"
exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload --reload-dir app
