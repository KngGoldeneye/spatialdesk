#!/bin/bash
# Installs SpatialDesk as an always-on service on Ubuntu 24.04+ or Debian 12+, with HTTPS.
# Run it again at any time to update.
#
#   curl -fsSL https://raw.githubusercontent.com/KngGoldeneye/spatialdesk/main/deploy/install.sh | sudo bash
#   ... | sudo bash -s -- desk.example.com     (with your own domain, already pointing at this server)
set -euo pipefail

REPO=${SPATIALDESK_REPO:-https://github.com/KngGoldeneye/spatialdesk}
REF=${SPATIALDESK_REF:-main}
# Listen on this address only, for machines with several. Empty means all of them.
BIND=${SPATIALDESK_BIND:-}
APP=/opt/spatialdesk NODE=/opt/spatialdesk-node DATA=/var/lib/spatialdesk CONF=/etc/spatialdesk.env
CADDY=/etc/caddy/Caddyfile MARK='# Managed by SpatialDesk'

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }
as_app() { sudo -u spatialdesk -H env PATH="$NODE/bin:$PATH" "$@"; }

install_packages() {
  say 'Installing system packages'
  export DEBIAN_FRONTEND=noninteractive
  # A brand new server is often busy updating itself. Wait for it.
  echo 'DPkg::Lock::Timeout "600";' >/etc/apt/apt.conf.d/80spatialdesk
  # Caddy's package ships a sample site. Remember whether a real one was here before us.
  if [ -f "$CADDY" ] && ! grep -qF "$MARK" "$CADDY" && ! grep -q 'root \* /usr/share/caddy' "$CADDY"; then
    die "$CADDY already serves something else on this machine. Use a server of its own for SpatialDesk."
  fi
  apt-get update -q
  swap_if_small
  apt-get install -yq --no-install-recommends ca-certificates curl git sudo xz-utils python3 make g++ caddy
  if ! command -v docker >/dev/null; then
    # Newer releases split the command line tool and the builder into packages of their own.
    local wanted=(docker.io) p
    for p in docker-cli docker-buildx; do if apt-cache show "$p" >/dev/null 2>&1; then wanted+=("$p"); fi; done
    apt-get install -yq --no-install-recommends "${wanted[@]}"
  fi
  systemctl enable --now docker
}

# Building needs more memory than the smallest servers have.
swap_if_small() {
  [ "$(awk '/MemTotal/ {print $2}' /proc/meminfo)" -lt 1900000 ] && [ -z "$(swapon --show --noheadings)" ] && [ ! -e /swapfile ] || return 0
  say 'Adding 2 GB of swap, because this server is small on memory'
  if fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap -q /swapfile && swapon /swapfile; then
    echo '/swapfile none swap sw 0 0' >>/etc/fstab
  else rm -f /swapfile; fi
}

install_node() {
  local arch file sums
  case "$(uname -m)" in x86_64) arch=x64 ;; aarch64) arch=arm64 ;; *) die "Unsupported processor: $(uname -m)" ;; esac
  sums=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt)
  file=$(grep -o "node-v[0-9.]*-linux-$arch.tar.xz" <<<"$sums" | head -1)
  if [ -x "$NODE/bin/node" ] && [ "node-$("$NODE/bin/node" -v)-linux-$arch.tar.xz" = "$file" ]; then return; fi
  say "Installing ${file%-linux*}"
  curl -fsSL "https://nodejs.org/dist/latest-v22.x/$file" -o "$TMP/$file"
  (cd "$TMP" && grep " $file\$" <<<"$sums" | sha256sum -c --quiet) || die 'The Node.js download is damaged. Try again.'
  rm -rf "$NODE.new"; mkdir -p "$NODE.new"
  tar -xJf "$TMP/$file" -C "$NODE.new" --strip-components=1 --no-same-owner
  rm -rf "$NODE"; mv "$NODE.new" "$NODE"
}

choose_domain() {
  if [ -n "$1" ]; then DOMAIN=$1
  elif [ -f "$CONF" ]; then DOMAIN=$(sed -n 's#^SPATIALDESK_URL=https://##p' "$CONF")
  else
    local ip
    ip=$(curl -4fsS https://api.ipify.org) || die 'Could not find this server'\''s public address. Give a domain name instead.'
    DOMAIN=${ip//./-}.sslip.io # a free name that always resolves to that address
  fi
  [[ $DOMAIN =~ ^[A-Za-z0-9.-]+$ ]] || die "\"$DOMAIN\" is not a domain name. Leave out https:// and any path."
}

build_app() {
  say 'Building SpatialDesk'
  id spatialdesk >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin spatialdesk
  usermod -aG docker spatialdesk
  install -d -o spatialdesk -g spatialdesk -m 750 "$DATA"
  # Build beside the running version, so a failed update leaves it untouched.
  rm -rf "$APP.new"
  git clone -q --depth 1 --branch "$REF" "$REPO" "$APP.new"
  chown -R spatialdesk:spatialdesk "$APP.new"
  (cd "$APP.new" && as_app npm ci --no-audit --no-fund && as_app npm run build)
  docker build -t spatialdesk-sandbox "$APP.new/sandbox"
  chown -R root:root "$APP.new" # the running service cannot rewrite its own code
}

write_config() {
  if [ -f "$CONF" ]; then sed -i "s#^SPATIALDESK_URL=.*#SPATIALDESK_URL=https://$DOMAIN#" "$CONF"
  else
    install -m 600 /dev/null "$CONF"
    cat >"$CONF" <<EOF
# Settings for SpatialDesk. After a change: sudo systemctl restart spatialdesk
SPATIALDESK_URL=https://$DOMAIN
SPATIALDESK_DATA=$DATA

# File space for each room's terminals, and disk space they may never use up, in MB.
#SPATIALDESK_ROOM_MB=1024
#SPATIALDESK_FREE_MB=2048

# To let the agents think with Claude, fill in the key and remove both # signs.
#AGENT_PROVIDER=anthropic
#ANTHROPIC_API_KEY=
EOF
    # Set up ahead of time, by the setup page or by hand.
    if [ -n "${ANTHROPIC_API_KEY:-}" ]; then
      sed -i "s/^#AGENT_PROVIDER/AGENT_PROVIDER/; s/^#ANTHROPIC_API_KEY=.*/ANTHROPIC_API_KEY=$ANTHROPIC_API_KEY/" "$CONF"
    fi
    if [ -n "${SPATIALDESK_KEY:-}" ]; then
      install -o spatialdesk -g spatialdesk -m 600 /dev/null "$DATA/access-key"
      printf '%s' "$SPATIALDESK_KEY" >"$DATA/access-key"
    fi
  fi
  cat >/etc/systemd/system/spatialdesk.service <<EOF
[Unit]
Description=SpatialDesk
After=network-online.target docker.service
Wants=network-online.target docker.service

[Service]
User=spatialdesk
WorkingDirectory=$APP
EnvironmentFile=$CONF
Environment=HOST=127.0.0.1 PORT=8787 NODE_ENV=production PATH=$NODE/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=$NODE/bin/node --import tsx server/index.ts
Restart=always
RestartSec=3
KillMode=mixed
ProtectSystem=strict
ReadWritePaths=$DATA
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
  cat >"$CADDY" <<EOF
$MARK
$DOMAIN {${BIND:+
	bind $BIND}
	encode gzip
	reverse_proxy 127.0.0.1:8787
}
EOF
  cat >/usr/local/bin/spatialdesk-link <<EOF
#!/bin/sh
# Prints the invite link. Anyone who has it can use this server's terminals.
[ "\$(id -u)" = 0 ] || { echo 'Run: sudo spatialdesk-link'; exit 1; }
echo "\$(sed -n 's/^SPATIALDESK_URL=//p' $CONF)/#room=\${1:-studio}&key=\$(cat $DATA/access-key)"
EOF
  cat >/usr/local/bin/spatialdesk-check-model <<EOF
#!/bin/sh
# Asks the configured model to do one tiny job.
[ "\$(id -u)" = 0 ] || { echo 'Run: sudo spatialdesk-check-model'; exit 1; }
exec systemd-run --quiet --wait --pipe --collect -p User=spatialdesk -p EnvironmentFile=$CONF python3 -B $APP/agent/check.py
EOF
  chmod 755 /usr/local/bin/spatialdesk-link /usr/local/bin/spatialdesk-check-model
}

start_caddy() {
  local other
  for _ in $(seq 6); do
    if systemctl restart caddy 2>/dev/null; then return; fi
    sleep 5
  done
  other=$(ss -ltnpH '( sport = :80 or sport = :443 )' | grep -v '"caddy"' || true)
  journalctl -u caddy -n 15 --no-pager
  if [ -n "$other" ]; then
    printf '%s\n' "$other"
    die 'The program shown above is using port 80 or 443, which SpatialDesk needs. Remove it (for example: sudo apt remove apache2 nginx), then run this again.'
  fi
  die 'The HTTPS server, Caddy, did not start. Its log is above.'
}

start() {
  say 'Starting'
  systemctl daemon-reload
  systemctl stop spatialdesk 2>/dev/null || true
  rm -rf "$APP.old"
  [ ! -d "$APP" ] || mv "$APP" "$APP.old"
  mv "$APP.new" "$APP"
  systemctl enable --now spatialdesk
  systemctl enable caddy
  start_caddy
  if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then ufw allow 80/tcp; ufw allow 443/tcp; fi
  for _ in $(seq 30); do
    if curl -fs -o /dev/null http://127.0.0.1:8787/; then
      rm -rf "$APP.old"
      say 'SpatialDesk is running, and will start again by itself after a crash or reboot.'
      printf '\n  Your invite link. Treat it like a password:\n\n    %s\n\n' "$(spatialdesk-link)"
      echo '  The first visit can take a minute while the HTTPS certificate arrives.'
      echo "  If it never loads, open ports 80 and 443 in your provider's firewall."
      return
    fi
    sleep 1
  done
  journalctl -u spatialdesk -n 30 --no-pager
  die "It did not start; the log is above. The previous version, if any, is in $APP.old."
}

main() {
  [ "$(id -u)" = 0 ] || die 'Run this with sudo.'
  [[ ${SPATIALDESK_KEY:-} =~ ^([A-Za-z0-9_-]{20,64})?$ ]] || die 'SPATIALDESK_KEY must be 20 to 64 letters, numbers, dashes or underscores.'
  [[ ${ANTHROPIC_API_KEY:-} =~ ^[A-Za-z0-9_-]*$ ]] || die 'ANTHROPIC_API_KEY has characters that do not belong in a key.'
  [[ $BIND =~ ^[0-9a-fA-F.:]*$ ]] || die 'SPATIALDESK_BIND must be an IP address.'
  export HOME=${HOME:-/root} # start-up scripts run without one
  command -v apt-get >/dev/null && [ -d /run/systemd/system ] || die 'This needs Ubuntu 24.04+ or Debian 12+.'
  TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
  install_packages
  choose_domain "${1:-}"
  install_node
  build_app
  write_config
  start
}
main "$@" # last line, so a download cut short runs nothing
