# syntax=docker/dockerfile:1.7
# CampaignIQ in one container: the API serves the built web interface.
# Defaults are the public-demo configuration: demo mode (no model calls), synthetic data, read-only (saving and
# review decisions are refused by the API), no historical run records.
# NOT YET BUILT OR RUN BY THE AUTHOR: Docker was not installed on the development machine. See docs/deployment.md.
#
#   docker build -t campaigniq .
#   docker run --rm -p 8000:8000 campaigniq            # then open http://127.0.0.1:8000
#
# The decision engine is the pinned copy in engine/ (see engine/ENGINE_MANIFEST.json); nothing outside this
# repository is needed to build.

FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONUTF8=1 \
    CAMPAIGNIQ_MODE=demo \
    CAMPAIGNIQ_READ_ONLY=1 \
    CAMPAIGNIQ_ENGINE_DIR=/app/engine \
    CAMPAIGNIQ_DATASET_DIR=/app/demo_data/dataset \
    CAMPAIGNIQ_VAR_DIR=/var/lib/campaigniq \
    CAMPAIGNIQ_STATIC_DIR=/app/web
COPY backend/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt
COPY engine/campaign_agent /app/engine/campaign_agent
COPY engine/ENGINE_MANIFEST.json /app/engine/ENGINE_MANIFEST.json
COPY backend/campaigniq_api /app/backend/campaigniq_api
COPY demo_data/dataset /app/demo_data/dataset
COPY --from=web /web/dist /app/web
RUN useradd --system --uid 10001 campaigniq && mkdir -p /var/lib/campaigniq && chown campaigniq /var/lib/campaigniq
USER campaigniq
# Hosting platforms usually assign the port in $PORT; 8000 otherwise.
ENV PORT=8000
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ[\"PORT\"]}/api/health', timeout=2)"
CMD ["sh", "-c", "exec python -m uvicorn campaigniq_api.main:app --app-dir /app/backend --host 0.0.0.0 --port \"$PORT\""]
