#!/usr/bin/env bash
# Start a throwaway Cosy stack on this machine, so the suite can run against images
# that are not released yet (for example ones built from a PR branch).
#
#   scripts/local-stack.sh up --backend-tag TAG --frontend-tag TAG [--cosy DIR] [--port N] [--tls]
#   scripts/local-stack.sh down      # removes the stack, its volumes and its game servers
#
# The config files and the .env come from the REAL functions in DIR/install_cosy.sh
# (default: ../Cosy), so a change to the installer's Docker config is tested too. What
# is skipped is what needs root: the systemd unit and the install under /opt.
# Ports are published on 127.0.0.1 only.
#
# --tls serves https://localhost through Caddy's own local CA on ports 80 and 443.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE="${ROOT}/.local-stack"
INSTALL_PATH="${STATE}/cosy"
export COMPOSE_PROJECT_NAME="cosy-local-stack"

die() { echo "local-stack: $*" >&2; exit 1; }

compose() {
  docker compose -f "${INSTALL_PATH}/config/docker-compose.yml" \
    -f "${STATE}/override.yml" --env-file "${INSTALL_PATH}/config/.env" "$@"
}

down() {
  [[ -f "${STATE}/override.yml" ]] || { echo "No local stack found."; return; }
  # Game servers are started by the backend, not by compose. Only remove containers
  # that are listed in the database of THIS stack.
  local ids
  ids=$(docker exec cosy-database psql -U cosy -d cosydb -Atc \
    'select uuid from game_server_entity' 2>/dev/null || true)
  compose stop backend >/dev/null 2>&1 || true
  for id in $ids; do docker rm -f "cosy-${id}" >/dev/null 2>&1 || true; done
  compose down --volumes --remove-orphans
  # Files in the volume directory belong to root, so a container has to delete them.
  docker run --rm -v "${STATE}:/state" alpine:latest rm -rf /state/cosy
  rm -rf "${STATE}"
}

up() {
  local cosy_dir="${ROOT}/../Cosy"
  BACKEND_TAG="" FRONTEND_TAG="" PORT=8080 ENABLE_TLS=false
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --backend-tag) BACKEND_TAG="$2"; shift 2 ;;
      --frontend-tag) FRONTEND_TAG="$2"; shift 2 ;;
      --cosy) cosy_dir="$2"; shift 2 ;;
      --port) PORT="$2"; shift 2 ;;
      --tls) ENABLE_TLS=true; shift ;;
      *) die "unknown option: $1" ;;
    esac
  done
  [[ -n "$BACKEND_TAG" && -n "$FRONTEND_TAG" ]] || die "--backend-tag and --frontend-tag are required"
  [[ ! -e "$STATE" ]] || die "a local stack already exists, run 'down' first"
  # The compose file uses fixed container names, so it would clash with a real install.
  ! docker container inspect cosy-backend >/dev/null 2>&1 || die "a cosy-backend container already exists"
  local installer="${cosy_dir}/install_cosy.sh"
  [[ -f "$installer" ]] || die "no install_cosy.sh in ${cosy_dir} (use --cosy DIR)"
  cosy_dir="$(cd "$cosy_dir" && pwd)"

  # Load only the named functions; sourcing the whole installer would run it.
  local fn
  for fn in info success warn error fatal sed_escape_replacement generate_password \
    generate_jwt_secret generate_htpasswd write_docker_htpasswd download_docker_configs \
    write_docker_env_file; do
    eval "$(sed -n "/^${fn}() *{.*}\$/p;/^${fn}() *{\$/,/^}/p" "$installer")"
    declare -F "$fn" >/dev/null || die "install_cosy.sh no longer has ${fn}(); update this script"
  done

  RED="" GREEN="" YELLOW="" BLUE="" CYAN="" BOLD="" NC=""
  COSY_TAG="local" DOMAIN="localhost" TLS_EMAIL="test@example.com"
  CONFIG_FILES_URL_PREFIX="file://${cosy_dir}"
  ADMIN_USERNAME="admin" POSTGRES_USER="cosy" LOKI_USER="loki-user" COSY_INFLUXDB_USERNAME="cosy"
  ADMIN_PASSWORD="$(generate_password)" POSTGRES_PASSWORD="$(generate_password)"
  LOKI_PASSWORD="$(generate_password)" COSY_INFLUXDB_PASSWORD="$(generate_password)"
  COSY_INFLUXDB_ADMIN_TOKEN="$(generate_password)" COSY_JWT_SECRET_KEY="$(generate_jwt_secret)"
  INFLUXDB_ORG="cosy-org" INFLUXDB_BUCKET="cosy-bucket"
  FOOTER_FULL_NAME="" FOOTER_EMAIL="" FOOTER_PHONE="" FOOTER_STREET="" FOOTER_CITY=""

  local url="http://localhost:${PORT}" proxy="nginx" ports="\"127.0.0.1:${PORT}:80\""
  if [[ "$ENABLE_TLS" == "true" ]]; then
    url="https://localhost" proxy="caddy" ports='"127.0.0.1:80:80", "127.0.0.1:443:443"'
  fi
  COSY_CORS_ORIGIN="$url"

  mkdir -p "${INSTALL_PATH}/volumes"
  write_docker_htpasswd
  download_docker_configs
  write_docker_env_file
  printf 'services:\n  %s:\n    ports: !override [%s]\n' "$proxy" "$ports" > "${STATE}/override.yml"

  compose up -d --quiet-pull
  local i
  for i in $(seq 90); do
    curl -fsSk "${url}/api/actuator/health" 2>/dev/null | grep -q '"status":"UP"' && break
    [[ $i -lt 90 ]] || { compose logs --tail 50 backend; die "stack did not become healthy"; }
    sleep 1
  done

  # Same summary format as the installer, because the suite parses its credentials.
  printf 'COSY installation completed successfully!\n  Username:           %s\n  Password:           %s\n  COSY:               %s\n' \
    "$ADMIN_USERNAME" "$ADMIN_PASSWORD" "$url" > "${STATE}/install.log"
  chmod 600 "${STATE}/install.log"
  cat > "${STATE}/test-env" <<ENV
export COSY_BASE_URL=${url}
export INSTALL_LOG=${STATE}/install.log
export INSTALL_DIR=${INSTALL_PATH}
export COSY_BACKEND_TAG=${BACKEND_TAG}
export COSY_FRONTEND_TAG=${FRONTEND_TAG}
ENV
  # Caddy's local CA is unknown to this machine.
  [[ "$ENABLE_TLS" != "true" ]] || cat >> "${STATE}/test-env" <<ENV
export COSY_INSECURE_TLS=1
export NODE_TLS_REJECT_UNAUTHORIZED=0
ENV
  echo "Ready: ${url} (login in .local-stack/install.log)"
  echo "Run the suite: source .local-stack/test-env && npx playwright test --workers=1"
}

case "${1:-}" in
  up) shift; up "$@" ;;
  down) down ;;
  *) sed -n '2,14p' "${BASH_SOURCE[0]}"; exit 1 ;;
esac
