#!/bin/sh
# Exercise failure paths without a daemon or credentials.
set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export PROJECT_DIR="$tmp" PATH="$tmp:$PATH" DRAIN_SECONDS=15
touch "$tmp/.env.production"
cat >"$tmp/docker" <<'EOF'
#!/bin/sh
echo "$*" >>calls
case "$*" in
  *"migrate deploy") [ "$FAIL" != migrate ] ;;
  *"--force-recreate"*"backend-"*) [ "$FAIL" != health ] ;;
  *"/health") echo '{"status":"ok"}' ;;
  *" -S "*)
    read -r marker slot sha <routes/active.conf
    if [ "$FAIL" = gateway ] && [ "$slot" = green ]; then exit 1; fi
    echo "X-Release: $sha-$slot" >&2 ;;
esac
EOF
printf '#!/bin/sh\nexit 0\n' >"$tmp/sleep"
cp "$tmp/sleep" "$tmp/flock"
chmod +x "$tmp/docker" "$tmp/sleep" "$tmp/flock"
export IMAGE_TAG=1111111111111111111111111111111111111111
export FAIL=health
if sh docker/deploy.sh; then exit 1; fi
test ! -f "$tmp/routes/active.conf"
export FAIL=
sh docker/deploy.sh
grep -qx "# blue $IMAGE_TAG" "$tmp/routes/active.conf"
grep -qx blue "$tmp/routes/worker"
: >"$tmp/calls"
sh docker/deploy.sh
if grep -q 'migrate deploy' "$tmp/calls"; then exit 1; fi
export IMAGE_TAG=2222222222222222222222222222222222222222
for strategy in low-memory blue-green; do
  export DEPLOY_STRATEGY=$strategy
  for failure in migrate health gateway; do
    : >"$tmp/calls"
    if FAIL=$failure sh docker/deploy.sh; then exit 1; fi
    grep -q '^# blue ' "$tmp/routes/active.conf"
    grep -qx blue "$tmp/routes/worker"
    if [ "$strategy" = low-memory ]; then
      grep -q 'start --wait .* backend-blue' "$tmp/calls"
      grep -q 'start --wait .* frontend-blue' "$tmp/calls"
      awk '/stop .* backend-blue/{stopped=1} /migrate deploy/ && !stopped {exit 1}' "$tmp/calls"
    elif grep -q 'stop .* backend-blue' "$tmp/calls"; then exit 1; fi
  done
done
sh docker/deploy.sh
grep -qx "# green $IMAGE_TAG" "$tmp/routes/active.conf"
grep -qx green "$tmp/routes/worker"
grep -q 'stop .* backend-blue' "$tmp/calls"
DEPLOY_STRATEGY=low-memory IMAGE_TAG=3333333333333333333333333333333333333333 sh docker/deploy.sh
grep -qx blue "$tmp/routes/worker"
grep -q 'stop .* backend-green' "$tmp/calls"
if grep -Eq 'down|prune|volume rm' "$tmp/calls"; then exit 1; fi
