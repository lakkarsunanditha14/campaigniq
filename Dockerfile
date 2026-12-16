# syntax=docker/dockerfile:1.7
# CampaignIQ in one container: the API serves the built web interface. Demo mode by default.
# NOT YET BUILT OR RUN: Docker is not installed on the development machine. See docs/deployment.md.
#
# The decision engine is a separate folder, passed as a named build context, so only its package is copied in
# (never its .env, cache or traces):
#   docker build --build-context engine=../hackerrank-orchestrate-december26/code -t campaigniq .
#   docker run --rm -p 8000:8000 campaigniq

FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONUTF8=1 \
    CAMPAIGNIQ_MODE=demo \
    CAMPAIGNIQ_ENGINE_DIR=/opt/engine \
    CAMPAIGNIQ_DATASET_DIR=/app/demo_data/dataset \
    CAMPAIGNIQ_VAR_DIR=/var/lib/campaigniq \
    CAMPAIGNIQ_STATIC_DIR=/app/web
# opencv (an engine dependency, used only by its media tools) needs these shared libraries to import.
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=engine requirements.txt /tmp/engine-requirements.txt
COPY backend/requirements.txt /tmp/backend-requirements.txt
RUN pip install --no-cache-dir -r /tmp/engine-requirements.txt -r /tmp/backend-requirements.txt
COPY --from=engine campaign_agent /opt/engine/campaign_agent
COPY backend/campaigniq_api /app/backend/campaigniq_api
COPY demo_data/dataset /app/demo_data/dataset
COPY --from=web /web/dist /app/web
RUN useradd --system --uid 10001 campaigniq && mkdir -p /var/lib/campaigniq && chown campaigniq /var/lib/campaigniq
USER campaigniq
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=2)"
CMD ["python", "-m", "uvicorn", "campaigniq_api.main:app", "--app-dir", "/app/backend", "--host", "0.0.0.0", "--port", "8000"]
