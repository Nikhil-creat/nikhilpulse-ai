FROM python:3.11-slim AS build
WORKDIR /w
COPY requirements*.txt ./
RUN python -m venv /venv && /venv/bin/pip install --no-cache-dir -r requirements.txt
ARG INSTALL_ML=false
RUN if [ "$INSTALL_ML" = "true" ]; then /venv/bin/pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch && /venv/bin/pip install --no-cache-dir -r requirements-ml.txt; fi

FROM python:3.11-slim
RUN useradd --create-home --uid 10001 app && mkdir /data && chown app /data
WORKDIR /srv
COPY --from=build /venv /venv
COPY --chown=app . .
ENV PATH=/venv/bin:$PATH CHROMA_DIR=/data/chroma HF_HOME=/data/hf PYTHONUNBUFFERED=1
USER app
EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=5s --retries=12 --start-period=20s CMD python -c "import urllib.request;urllib.request.urlopen('http://localhost:8000/api/health')"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
