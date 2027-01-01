#!/bin/sh
# Exercise failure paths without a daemon or credentials.
set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export PROJECT_DIR="$tmp" PATH="$tmp:$PATH" DRAIN_SECONDS=0
touch "$tmp/.env.production"
cat >"$tmp/docker" <<'EOF'
#!/bin/sh
echo "$*" >>calls
case "$*" in
  *"migrate deploy") [ "$FAIL" != migrate ] ;;
  *"--force-recreate"*) [ "$FAIL" != start ] ;;
  *"/health") echo '{"status":"ok"}' ;;
  *" -S "*)
    [ "$FAIL" != gateway ] || exit 1
    echo "X-Release: $IMAGE_TAG-$(awk 'NR==1 {print $2}' routes/active.conf)" >&2 ;;
esac
EOF
printf '#!/bin/sh\nexit 0\n' >"$tmp/sleep"
cp "$tmp/sleep" "$tmp/flock"
chmod +x "$tmp/docker" "$tmp/sleep" "$tmp/flock"
export IMAGE_TAG=1111111111111111111111111111111111111111
sh docker/deploy.sh
grep -qx "# blue $IMAGE_TAG" "$tmp/routes/active.conf"
: >"$tmp/calls"
sh docker/deploy.sh
test ! -s "$tmp/calls"
export IMAGE_TAG=2222222222222222222222222222222222222222
for failure in migrate start gateway; do
  if FAIL=$failure sh docker/deploy.sh; then exit 1; fi
  grep -q '^# blue ' "$tmp/routes/active.conf"
  if grep -q 'stop frontend-blue' "$tmp/calls"; then exit 1; fi
done
test "$(grep -c 'nginx -s reload' "$tmp/calls")" -eq 2
sh docker/deploy.sh
grep -qx "# green $IMAGE_TAG" "$tmp/routes/active.conf"
grep -q 'stop frontend-blue backend-blue' "$tmp/calls"
