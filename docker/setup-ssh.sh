#!/bin/sh
set -eu
umask 077
mkdir -p ~/.ssh
printf '%s\n' "${ECS_SSH_PRIVATE_KEY:?}" > ~/.ssh/resumepilot_deploy
printf '%s\n' "${ECS_KNOWN_HOSTS:?}" > ~/.ssh/resumepilot_hosts
cat >> ~/.ssh/config <<EOF
Host release-ecs
  HostName ${ECS_HOST:?}
  Port ${ECS_PORT:?}
  User ${ECS_USER:?}
  IdentityFile ~/.ssh/resumepilot_deploy
  IdentitiesOnly yes
  BatchMode yes
  ConnectTimeout 15
  StrictHostKeyChecking yes
  UserKnownHostsFile ~/.ssh/resumepilot_hosts
EOF
