# Evident backend + worker image (FastAPI, OCR and background processing)
FROM python:3.11-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    DEBIAN_FRONTEND=noninteractive

# Tesseract with English, Hindi and Marathi traineddata; libgomp is required by scikit-learn.
RUN apt-get update && apt-get install -y --no-install-recommends \
    tesseract-ocr tesseract-ocr-eng tesseract-ocr-hin tesseract-ocr-mar \
    libgomp1 curl ca-certificates postgresql-client \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt ./
RUN pip install -r requirements.txt

COPY . .

ENV EVIDENT_DATABASE_URL=postgresql+psycopg://evident:evident@db:5432/evident \
    EVIDENT_STORAGE_DIR=/data/storage \
    EVIDENT_BACKUP_DIR=/data/backups \
    EVIDENT_MODEL_DIR=/data/models \
    EVIDENT_SCHEDULER_ENABLED=false \
    EVIDENT_DEMO_ACCOUNTS=false \
    EVIDENT_ENVIRONMENT=production

RUN mkdir -p /data/storage /data/backups /data/models /app/data

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=5 \
  CMD curl -fsS http://127.0.0.1:8000/api/health || exit 1

# Wait for the database, apply pending migrations, verify the schema, then start the API.
# Run the separate worker service for reminders/backups.
CMD ["sh", "-c", "python -m app.startup && exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --proxy-headers"]
