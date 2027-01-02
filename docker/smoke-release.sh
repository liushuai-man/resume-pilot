#!/bin/sh
# Run only on the disposable GitHub-hosted runner with the candidate images.
set -eu
export PROJECT_DIR DRAIN_SECONDS=15 DEPLOY_STRATEGY=blue-green
PROJECT_DIR=$(mktemp -d)
cp docker-compose.production.yml "$PROJECT_DIR/"
cat >"$PROJECT_DIR/.env.production" <<'EOF'
NODE_ENV=production
PORT=4000
APP_PORT=18081
POSTGRES_PASSWORD=smoke
DATABASE_URL=postgresql://resume_pilot:smoke@db:5432/resume_pilot
REDIS_URL=redis://redis:6379
JWT_SECRET=ci-only
FRONTEND_URL=http://localhost:18081
GITHUB_REDIRECT_URI=http://localhost:18081/callback
EOF
export COMPOSE_PROJECT_NAME="release-smoke-$$"
compose() {
  docker compose --env-file "$PROJECT_DIR/.env.production" -f "$PROJECT_DIR/docker-compose.production.yml" "$@"
}
trap 'compose down -v' EXIT
sh docker/deploy.sh
compose exec -T backend-blue node dist/init-templates.js
curl -fsS http://localhost:18081/health
FORCE_RELEASE=true sh docker/deploy.sh &
pid=$!
while kill -0 "$pid" 2>/dev/null; do
  curl -fsS --max-time 5 http://localhost:18081/health >/dev/null
  sleep 1
done
wait "$pid"
grep -qx "# green $IMAGE_TAG" "$PROJECT_DIR/routes/active.conf"
curl -fsS http://localhost:18081/health
