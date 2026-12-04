#!/usr/bin/env sh
# Creates .env with random secrets (once) and starts the stack.
set -eu
cd "$(dirname "$0")"
rand() { od -An -N24 -tx1 /dev/urandom | tr -d ' \n'; }
if [ ! -f .env ]; then
  sed -e "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(rand)/" -e "s/^SECRET_KEY=.*/SECRET_KEY=$(rand)/" \
      -e "s/^DAEMON_TOKEN=.*/DAEMON_TOKEN=$(rand)/" -e "s/^GRAFANA_PASSWORD=.*/GRAFANA_PASSWORD=$(rand)/" .env.example > .env
  chmod 600 .env
  echo "Created .env with random secrets"
fi
MODEL=frontend/public/models/face_landmarker.task
if [ ! -s "$MODEL" ]; then
  mkdir -p "$(dirname "$MODEL")"
  curl -fsSL -o "$MODEL" https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task \
    || { rm -f "$MODEL"; echo "Model download failed; the browser will fetch it on first camera use"; }
fi
docker compose up --build -d
echo "App http://localhost:3000 | API http://localhost:8000/docs | Grafana http://localhost:3001 (user admin, password in .env)"
