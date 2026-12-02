#!/bin/sh
# Helper di server. Jalankan dari folder repo ini.
#   ./server.sh up       build + nyalakan
#   ./server.sh update   git pull, build ulang, restart
#   ./server.sh logs
#   ./server.sh stop
#   ./server.sh status
set -eu
cd "$(dirname "$0")"
mkdir -p data
export SHIORI_UID="$(id -u)" SHIORI_GID="$(id -g)"
case "${1:-}" in
  up)     docker compose up -d --build ;;
  update) git pull --ff-only && docker compose up -d --build ;;
  logs)   docker compose logs -f --tail=100 ;;
  stop)   docker compose stop ;;
  status) docker compose ps
          docker compose exec ts tailscale funnel status || true ;;
  *)      echo "usage: $0 up|update|logs|stop|status"; exit 1 ;;
esac
