#!/bin/sh
set -eu

PROJECT_DIR="${PROJECT_DIR:-/root/resume-pilot}"
COMPOSE_FILE="docker-compose.production.yml"

cd "$PROJECT_DIR"

if [ ! -f .env.production ]; then
  echo "ERROR: $PROJECT_DIR/.env.production does not exist" >&2
  exit 1
fi

compose() {
  docker compose --env-file .env.production -f "$COMPOSE_FILE" "$@"
}

pull_image() {
  service="$1"
  attempt=1
  max_attempts=5

  while [ "$attempt" -le "$max_attempts" ]; do
    echo "Pulling $service image (attempt $attempt/$max_attempts)..."
    if compose pull "$service"; then
      return 0
    fi

    if [ "$attempt" -eq "$max_attempts" ]; then
      echo "ERROR: failed to pull $service image after $max_attempts attempts" >&2
      return 1
    fi

    delay=$((attempt * 10))
    echo "Image pull was interrupted; retrying in ${delay}s..." >&2
    sleep "$delay"
    attempt=$((attempt + 1))
  done
}

exec 9>.release.lock
flock -n 9 || { echo "Deployment already running" >&2; exit 1; }
: "${IMAGE_TAG:?Set IMAGE_TAG to the full commit SHA}"
echo "$IMAGE_TAG" | grep -Eq '^[0-9a-f]{40}$' || exit 1
mkdir -p routes
route=routes/active.conf
active=
if [ -f "$route" ]; then
  active=$(awk 'NR==1 {print $2}' "$route")
  case "$active" in
    blue) next=green ;;
    green) next=blue ;;
    *) echo "Invalid active route" >&2; exit 1 ;;
  esac
  if [ "${FORCE_RELEASE:-false}" != true ] && grep -qx "# $active $IMAGE_TAG" "$route"; then
    echo "Already deployed $IMAGE_TAG"
    exit 0
  fi
else
  next=blue
fi

backend=backend-$next
frontend=frontend-$next
pull_image "$backend"
pull_image "$frontend"
compose up -d --no-recreate --wait --wait-timeout 150 db redis
compose run --rm --no-deps "$backend" node node_modules/prisma/build/index.js migrate deploy

# Only the inactive pair can be recreated. Keep shared storage and the live pair.
switching=false
cleanup() {
  status=$?
  trap - EXIT
  set +e
  if [ "$switching" = true ]; then
    if [ -n "$active" ]; then
      mv routes/previous "$route" && compose exec -T gateway nginx -s reload || {
        echo "Rollback failed. Check gateway before stopping either pair." >&2
        exit 1
      }
    else
      compose stop gateway
      rm -f "$route"
    fi
  fi
  compose stop "$frontend" "$backend"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
compose up -d --no-deps --force-recreate --wait --wait-timeout 180 "$backend" "$frontend"
compose exec -T "$frontend" wget -T 5 -qO- http://127.0.0.1/health | grep -q '"status":"ok"'

cat >routes/candidate <<EOF
# $next $IMAGE_TAG
server {
  listen 80;
  client_max_body_size 10m;
  resolver 127.0.0.11 valid=2s ipv6=off;
  location / {
    set \$origin http://$frontend;
    proxy_pass \$origin;
    proxy_http_version 1.1;
    proxy_set_header Host \$http_host;
    proxy_set_header X-Forwarded-For \$remote_addr;
    proxy_buffering off;
    proxy_read_timeout 600s;
    add_header X-Release "$IMAGE_TAG-$next" always;
  }
}
EOF
if [ -n "$active" ]; then cp "$route" routes/previous; fi
switching=true
mv routes/candidate "$route"
compose up -d --no-recreate gateway
compose exec -T gateway nginx -t
compose exec -T gateway nginx -s reload

probe() {
  headers=$(compose exec -T gateway wget -T 4 -S -O /dev/null http://127.0.0.1/ 2>&1) &&
  echo "$headers" | grep -qi "X-Release: $IMAGE_TAG-$next" &&
  compose exec -T gateway wget -T 4 -qO- http://127.0.0.1/health | grep -q '"status":"ok"'
}
attempt=0
until probe; do
  attempt=$((attempt + 1))
  [ "$attempt" -lt 10 ] || { echo "Gateway probe failed" >&2; exit 1; }
  sleep 2
done
trap - EXIT HUP INT TERM
echo "Serving $IMAGE_TAG on $next"
if [ -n "$active" ]; then
  sleep "${DRAIN_SECONDS:-90}"
  compose stop "frontend-$active" "backend-$active"
fi
