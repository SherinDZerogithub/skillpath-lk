FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
ENV REFERENCE_DIR=/data/reference CURATED_DIR=/data/curated GITHUB_DEMO_DIR=/data/demo/github \
    DISTILBERT_MODEL_DIR=/ml/models/distilbert-skill-ner
EXPOSE 8000
