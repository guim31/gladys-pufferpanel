#!/bin/sh
# -----------------------------------------------------------------------------
# A throwaway PufferPanel 3 for `npm run test:real`, in Docker, without any
# port published on the host: the panel container `gladys-test-pufferpanel-panel`
# on the bridge network `gladys-test-pufferpanel`, an admin account, two tiny
# "game" servers (a shell loop: no download, a few kB of disk) and an OAuth2
# client created through the API, as a user would in Account → OAuth2 clients.
#
# Prints the environment of the real test. Remove everything with
#   docker rm -f gladys-test-pufferpanel-panel gladys-test-pufferpanel-mc && docker network rm gladys-test-pufferpanel
#
# The test servers run in the "host" environment of the panel container:
# PUFFER_PLATFORM is emptied (no Docker socket needed) and unshare is
# disabled (no user namespaces in an unprivileged container). The server
# answers `stop` (exit 0), `crash` (exit 3) and `burn` (busy loop) on its console.
# -----------------------------------------------------------------------------
set -eu

IMAGE="${PUFFERPANEL_IMAGE:-pufferpanel/pufferpanel:latest}"
NAME=gladys-test-pufferpanel-panel
NET=gladys-test-pufferpanel
PASSWORD="test-$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')"

docker network inspect "$NET" >/dev/null 2>&1 || docker network create "$NET" >/dev/null
docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" --network "$NET" --memory 512m \
  -e PUFFER_PLATFORM= -e PUFFER_DOCKER_DISALLOWHOST=false -e PUFFER_SECURITY_DISABLEUNSHARE=true \
  "$IMAGE" >/dev/null
# The tty environment runs `bash -c`: the image only has busybox sh.
docker exec "$NAME" sh -c 'printf "#!/bin/sh\nexec /bin/sh \"\$@\"\n" > /bin/bash && chmod +x /bin/bash'

IP=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$NAME")
PANEL="http://$IP:8080"
i=0
until curl -sf "$PANEL/api/settings" >/dev/null 2>&1 || curl -s -o /dev/null -w '%{http_code}' "$PANEL/auth/login" | grep -q '[0-9]'; do
  i=$((i + 1)); [ "$i" -lt 60 ] || { echo "panel not up" >&2; exit 1; }
  sleep 1
done
sleep 2
docker exec "$NAME" /pufferpanel/bin/pufferpanel user add --admin --name admin \
  --email admin@example.com --password "$PASSWORD" >/dev/null

JAR=$(mktemp)
trap 'rm -f "$JAR"' EXIT
curl -sf -c "$JAR" -H 'content-type: application/json' \
  -d "{\"email\":\"admin@example.com\",\"password\":\"$PASSWORD\"}" "$PANEL/auth/login" >/dev/null

server() {
  # $1 id (8 hex digits), $2 name, $3 extra JSON members of the definition
  curl -sf -b "$JAR" -X PUT -H 'content-type: application/json' "$PANEL/api/servers/$1" -d "{
    \"node\": 0, \"name\": \"$2\", \"users\": [\"admin\"], \"type\": \"test\", \"display\": \"$2\",
    \"data\": {}, \"install\": [],
    \"run\": {
      \"command\": \"sh game.sh\",
      \"stop\": \"stop\", \"autostart\": false, \"autorecover\": false, \"autorestart\": false
    },
    \"environment\": { \"type\": \"host\" }${3:-}
  }" >/dev/null
  # The "game": a console loop. The panel runs the command by word splitting,
  # without shell quoting, hence a script file.
  docker exec -i "$NAME" sh -c "cat > /var/lib/pufferpanel/servers/$1/game.sh" <<'GAME'
echo "Game ready"
while read -r line; do
  case "$line" in
    stop) echo "Saving and leaving"; exit 0 ;;
    crash) echo "Boom"; exit 3 ;;
    burn) while :; do :; done ;;
    *) echo "got $line" ;;
  esac
done
GAME
}
server a1b2c3d4 "Test game"
server b5c6d7e8 "Second game"
# A "Minecraft" server: the panel queries its players (Server List Ping) at
# the address of its data, here a fake answering in a sidecar container.
docker rm -f gladys-test-pufferpanel-mc >/dev/null 2>&1 || true
docker run -d --name gladys-test-pufferpanel-mc --network "$NET" --memory 64m \
  -v "$(cd "$(dirname "$0")" && pwd)/fake-minecraft.mjs:/fake-minecraft.mjs:ro" \
  "${NODE_IMAGE:-mirror.gcr.io/library/node:24-alpine}" node /fake-minecraft.mjs >/dev/null
# The panel wants an IP or a FQDN.
MC_IP=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' gladys-test-pufferpanel-mc)
server c9d0e1f2 "Minecraft lobby" ", \"query\": { \"type\": \"minecraft\" },
    \"data\": { \"ip\": { \"value\": \"$MC_IP\" }, \"port\": { \"type\": \"integer\", \"value\": 25565 } }"

CLIENT=$(curl -sf -b "$JAR" -H 'content-type: application/json' \
  -d '{"name":"gladys","description":"Gladys real test"}' "$PANEL/api/self/oauth2")
echo "PUFFERPANEL_URL=$PANEL"
echo "PUFFERPANEL_CLIENT_ID=$(printf '%s' "$CLIENT" | sed 's/.*"client_id":"\([^"]*\)".*/\1/')"
echo "PUFFERPANEL_CLIENT_SECRET=$(printf '%s' "$CLIENT" | sed 's/.*"client_secret":"\([^"]*\)".*/\1/')"
echo "PUFFERPANEL_SERVER=a1b2c3d4"
