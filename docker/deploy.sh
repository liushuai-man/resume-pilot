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

# Read only simple deployment options. Never source the secrets file.
option() {
  awk -F= -v key="$1" '$1==key {v=$2} END {sub(/\r$/, "", v); print v}' .env.production
}
strategy=${DEPLOY_STRATEGY:-$(option DEPLOY_STRATEGY)}
strategy=${strategy:-blue-green}
drain=${DRAIN_SECONDS:-$(option DRAIN_SECONDS)}
drain=${drain:-90}
case "$strategy" in low-memory|blue-green) ;; *) exit 1 ;; esac
case "$drain" in *[!0-9]*) exit 1 ;; esac
[ "$drain" -ge 1 ] && [ "$drain" -le 600 ] || exit 1
compose config -q
mkdir -p routes
route=routes/active.conf
active=
legacy_backend=
legacy_frontend=
next=blue
if [ -f "$route" ]; then
  read -r marker active previous <"$route"
  [ "$marker" = "#" ] && echo "$previous" | grep -Eq '^[0-9a-f]{40}$' || exit 1
  case "$active" in
    blue) next=green ;;
    green) next=blue ;;
    *) echo "Invalid active route" >&2; exit 1 ;;
  esac
else
  # Upgrade the old single-pair project without recreating its containers.
  running=$(compose ps --orphans --status running --no-trunc --format '{{.Service}} {{.ID}}')
  legacy_backend=$(echo "$running" | awk '$1=="backend" {print $2}')
  legacy_frontend=$(echo "$running" | awk '$1=="frontend" {print $2}')
  if [ -n "$legacy_backend$legacy_frontend" ]; then
    for id in "$legacy_backend" "$legacy_frontend"; do
      [ "${#id}" -eq 64 ] || { echo "Incomplete legacy pair" >&2; exit 1; }
    done
    docker exec "$legacy_backend" sh -c 'if [ -d /uploads ]; then cp -an /uploads/. /app/uploads/; fi'
  fi
fi

worker() {
  printf '%s\n' "$1" >routes/worker.tmp || return 1
  mv routes/worker.tmp routes/worker
}

# Nginx SIGQUIT closes listeners and waits for in-flight streams. The backend
# receives the remainder of the same grace period for its current job.
stop_pair() {
  deadline=$(($(date +%s) + drain))
  compose stop -t "$drain" "frontend-$1" || return 1
  remaining=$((deadline - $(date +%s)))
  if [ "$remaining" -lt 1 ]; then remaining=1; fi
  compose stop -t "$remaining" "backend-$1"
}

probe() {
  headers=$(compose exec -T gateway wget -T 4 -S -O /dev/null http://127.0.0.1/ 2>&1) &&
  echo "$headers" | grep -qi "X-Release: $1-$2" &&
  compose exec -T gateway wget -T 4 -qO- http://127.0.0.1/health | grep -q '"status":"ok"'
}

verify() {
  attempt=0
  until probe "$1" "$2"; do
    attempt=$((attempt + 1))
    [ "$attempt" -lt 10 ] || return 1
    sleep 2
  done
}

if [ -n "$active" ] && [ "${FORCE_RELEASE:-false}" != true ] &&
   [ "$previous" = "$IMAGE_TAG" ] && probe "$previous" "$active"; then
  stop_pair "$next"
  worker "$active"
  exit 0
fi

backend=backend-$next
frontend=frontend-$next
pull_image "$backend"
pull_image "$frontend"
if [ -z "$active" ]; then pull_image gateway; fi
compose up -d --no-recreate --wait --wait-timeout 150 db redis
stop_pair "$next"
worker "$active"
legacy_stopped=false
stopped=false
switching=false
rollback() {
  if [ "$stopped" = true ]; then
    # Start the original containers with their original images and environment.
    stop_pair "$next" || return 1
    compose start --wait --wait-timeout 180 "backend-$active" || return 1
    compose start --wait --wait-timeout 90 "frontend-$active" || return 1
  fi
  if [ "$switching" = true ]; then
    if [ -z "$active" ]; then
      compose stop gateway || return 1
      rm -f "$route"
    else
      cp routes/previous routes/restore && mv routes/restore "$route" || return 1
      compose up -d --no-recreate gateway || return 1
      compose exec -T gateway nginx -s reload || return 1
    fi
  fi
  if [ -n "$active" ]; then
    worker "$active" || return 1
    verify "$previous" "$active" || return 1
  fi
  if [ "$stopped" = false ]; then stop_pair "$next" || return 1; fi
  if [ "$legacy_stopped" = true ]; then
    for id in "$legacy_backend" "$legacy_frontend"; do
      docker start "$id" || return 1
      attempt=0
      until [ "$(docker inspect -f '{{.State.Health.Status}}' "$id")" = healthy ]; do
        attempt=$((attempt + 1))
        [ "$attempt" -lt 60 ] || return 1
        sleep 2
      done
    done
  fi
}
cleanup() {
  trap - EXIT HUP INT TERM
  echo "Release failed, rolling back" >&2
  rollback || echo "ROLLBACK FAILED: inspect gateway and containers" >&2
  exit 1
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

if [ -n "$legacy_backend" ]; then
  legacy_stopped=true
  docker stop -t "$drain" "$legacy_frontend"
  docker stop -t "$drain" "$legacy_backend"
elif [ "$strategy" = low-memory ] && [ -n "$active" ]; then
  stopped=true
  worker none
  stop_pair "$active"
fi
compose run --rm --no-deps "$backend" node node_modules/prisma/build/index.js migrate deploy
compose up -d --no-deps --force-recreate --wait --wait-timeout 180 "$backend"
compose up -d --no-deps --force-recreate --wait --wait-timeout 90 "$frontend"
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

verify "$IMAGE_TAG" "$next"
trap - EXIT HUP INT TERM
if [ -n "$active" ] && [ "$stopped" = false ]; then
  worker none
  stop_pair "$active"
fi
worker "$next"
echo "Serving $IMAGE_TAG on $next ($strategy)"
