#!/usr/bin/env bash
set -euo pipefail

# Deploy Home Assistant Container to Timeweb and point Caddy at ha.alenos.ru
#
# Usage (from a machine that can SSH):
#   SSH_HOST=timeweb-n8n ./homeassistant/deploy.sh
#   # or:
#   SSH_HOST=root@5.42.116.238 ./homeassistant/deploy.sh

SSH_HOST="${SSH_HOST:-timeweb-n8n}"
REMOTE_DIR="${REMOTE_DIR:-/opt/homeassistant}"
DOMAIN="${DOMAIN:-ha.alenos.ru}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "==> Target: $SSH_HOST → $REMOTE_DIR ($DOMAIN)"

ssh "$SSH_HOST" "command -v docker >/dev/null || { echo 'Docker not installed'; exit 1; }"
ssh "$SSH_HOST" "docker compose version >/dev/null 2>&1 || docker-compose version >/dev/null 2>&1 || { echo 'docker compose missing'; exit 1; }"

echo "==> Upload files"
ssh "$SSH_HOST" "mkdir -p '$REMOTE_DIR/config' '$REMOTE_DIR/config/.storage'"
scp "$SCRIPT_DIR/docker-compose.yml" "$SSH_HOST:$REMOTE_DIR/docker-compose.yml"
scp "$SCRIPT_DIR/Caddyfile.ha.alenos.ru" "$SSH_HOST:$REMOTE_DIR/Caddyfile.ha.alenos.ru"
# Do not overwrite existing HA config on re-deploy
scp "$SCRIPT_DIR/config/configuration.yaml" "$SSH_HOST:$REMOTE_DIR/config/configuration.yaml.new"
scp "$SCRIPT_DIR/config/http.storage.seed.json" "$SSH_HOST:$REMOTE_DIR/config/http.storage.seed.json"
ssh "$SSH_HOST" "
  if [[ ! -f '$REMOTE_DIR/config/configuration.yaml' ]]; then
    mv '$REMOTE_DIR/config/configuration.yaml.new' '$REMOTE_DIR/config/configuration.yaml'
  else
    rm -f '$REMOTE_DIR/config/configuration.yaml.new'
    echo 'Keeping existing configuration.yaml'
  fi
  # HA 2026.12+: trusted_proxies must be in .storage/http (YAML http: is ignored/migrated)
  if [[ ! -f '$REMOTE_DIR/config/.storage/http' ]]; then
    cp '$REMOTE_DIR/config/http.storage.seed.json' '$REMOTE_DIR/config/.storage/http'
    echo 'Seeded .storage/http with trusted_proxies for Caddy'
  else
    echo 'Keeping existing .storage/http'
  fi
"

echo "==> Ensure Caddy site for $DOMAIN"
ssh "$SSH_HOST" "bash -s" <<EOF
set -euo pipefail
DOMAIN='$DOMAIN'
REMOTE_DIR='$REMOTE_DIR'
SITE_FILE="/etc/caddy/conf.d/\${DOMAIN}.caddy"
mkdir -p /etc/caddy/conf.d 2>/dev/null || true

# Prefer drop-in if main Caddyfile imports conf.d; otherwise append once.
if [[ -f /etc/caddy/Caddyfile ]] && grep -q 'conf.d' /etc/caddy/Caddyfile 2>/dev/null; then
  cp "\$REMOTE_DIR/Caddyfile.ha.alenos.ru" "\$SITE_FILE"
elif [[ -f /etc/caddy/Caddyfile ]]; then
  if ! grep -q "\$DOMAIN" /etc/caddy/Caddyfile; then
    echo '' >> /etc/caddy/Caddyfile
    cat "\$REMOTE_DIR/Caddyfile.ha.alenos.ru" >> /etc/caddy/Caddyfile
  fi
elif [[ -d /etc/caddy ]]; then
  cp "\$REMOTE_DIR/Caddyfile.ha.alenos.ru" "\$SITE_FILE"
  echo "Wrote \$SITE_FILE — make sure main Caddyfile imports /etc/caddy/conf.d/*.caddy"
else
  echo "WARN: /etc/caddy not found. Add reverse_proxy manually:"
  cat "\$REMOTE_DIR/Caddyfile.ha.alenos.ru"
fi

if command -v systemctl >/dev/null && systemctl is-active --quiet caddy; then
  caddy validate --config /etc/caddy/Caddyfile 2>/dev/null || true
  systemctl reload caddy || systemctl restart caddy
elif command -v caddy >/dev/null; then
  echo "Caddy binary present but not via systemd — reload manually if needed"
fi
EOF

echo "==> Pull and start Home Assistant"
ssh "$SSH_HOST" "bash -s" <<EOF
set -euo pipefail
cd '$REMOTE_DIR'
if docker compose version >/dev/null 2>&1; then
  docker compose pull
  docker compose up -d
else
  docker-compose pull
  docker-compose up -d
fi
docker ps --filter name=homeassistant --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
EOF

echo
echo "==> Done"
echo "Open: https://$DOMAIN"
echo "First visit: create admin user, then install HACS → Tuya / Pushok / Yandex Smart Home"
echo "DNS check: dig +short $DOMAIN   # should be 5.42.116.238"
