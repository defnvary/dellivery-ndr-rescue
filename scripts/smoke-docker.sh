#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
name="dellivery-p0-$$-$RANDOM"
network="$name"
mongo="$name-mongo"
app="$name-app"
image="$name:smoke"
cleanup() {
  local status=$?
  if (( status != 0 )); then
    docker ps -a --filter "name=$name" --format '{{.Names}} {{.Status}}' || true
    docker logs "$app" 2>&1 || true
  fi
  docker unpause "$mongo" >/dev/null 2>&1 || true
  docker rm -fv "$app" "$mongo" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
  docker image rm "$image" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker build --no-cache -t "$image" .
docker network create "$network" >/dev/null
docker run -d --name "$mongo" --network "$network" --network-alias mongo \
  -p 127.0.0.1::27017 mongo:latest --bind_ip_all --replSet rs0 >/dev/null
mongo_eval() { docker exec "$mongo" mongosh --quiet --eval "$1"; }
wait_for() {
  for _ in {1..30}; do
    if "$@"; then return; fi
    sleep 1
  done
  echo "Timed out: $*" >&2
  return 1
}
mongo_up() { mongo_eval 'db.adminCommand({ping:1}).ok' 2>/dev/null | grep -qx 1; }
mongo_primary() { mongo_eval 'db.hello().isWritablePrimary' 2>/dev/null | grep -qx true; }
wait_for mongo_up
mongo_eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"mongo:27017"}]})' >/dev/null
wait_for mongo_primary
mongo_port=$(docker port "$mongo" 27017/tcp | cut -d: -f2)
MONGODB_TEST_URI="mongodb://127.0.0.1:$mongo_port/?directConnection=true" npm run test:integration

docker run -d --name "$app" --network "$network" -p 127.0.0.1::8080 -e PORT=8080 \
  -e MONGODB_URI='mongodb://mongo:27017/?replicaSet=rs0' -e MONGODB_DB=p0_smoke "$image" >/dev/null
app_port=$(docker port "$app" 8080/tcp | cut -d: -f2)
base="http://127.0.0.1:$app_port"
app_ready() { curl -fsS --max-time 4 "$base/readyz" 2>/dev/null | grep -Fxq '{"status":"ready"}'; }
wait_for app_ready
curl -fsS --max-time 4 "$base/healthz" | grep -Fxq '{"status":"ok"}'
html=$(curl -fsS --max-time 4 "$base/")
printf '%s\n' "$html" | grep -Fq 'Dellivery NDR Rescue'
asset=$(grep -oE '/assets/[^" ]+\.js' <<<"$html")
curl -fsS --max-time 4 "$base$asset" -o /dev/null
[[ $(curl -sS --max-time 4 -o /dev/null -w '%{http_code}' "$base/api/unknown") == 404 ]]
fingerprint() { mongo_eval 'const x=db.getSiblingDB("p0_smoke").app_metadata.findOne({service:"ndr-rescue"}); print(x._id + ":" + x.initializedAt.toISOString());'; }
before=$(fingerprint)

docker pause "$mongo" >/dev/null
[[ $(curl -sS --max-time 4 -o /dev/null -w '%{http_code}' "$base/readyz") == 503 ]]
curl -fsS --max-time 4 "$base/healthz" | grep -Fxq '{"status":"ok"}'
docker unpause "$mongo" >/dev/null
wait_for app_ready
docker restart "$app" >/dev/null
app_port=$(docker port "$app" 8080/tcp | cut -d: -f2)
base="http://127.0.0.1:$app_port"
wait_for app_ready
[[ $(fingerprint) == "$before" ]]
echo 'Production image: SPA/assets, liveness, readiness outage and recovery, app restart, and persisted marker verified.'
