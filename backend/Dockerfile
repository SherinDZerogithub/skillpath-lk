FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
ENV REFERENCE_DIR=/data/reference CURATED_DIR=/data/curated GITHUB_DEMO_DIR=/data/demo/github \
    DISTILBERT_MODEL_DIR=/ml/models/distilbert-skill-ner
EXPOSE 8000
# docker-compose.yml replaces this with scripts/start-backend.sh (data loading + auto-reload for development)
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
