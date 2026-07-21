#!/usr/bin/env bash
#
# Local containerized build / test / preview for openttd-web (podman).
#
#   scripts/local.sh gate         # typecheck + lint + test + build (default)
#   scripts/local.sh test         # just the vitest suite
#   scripts/local.sh determinism  # just the determinism replay suite
#   scripts/local.sh build        # produce ./dist on the host (via the image)
#   scripts/local.sh preview      # serve the built app at http://localhost:8080
#   scripts/local.sh dev          # live dev server at http://localhost:5173
#   scripts/local.sh server       # multiplayer relay at ws://localhost:7777
#   scripts/local.sh shell        # a shell inside the ci image
#   scripts/local.sh clean        # remove images + volumes
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v podman >/dev/null 2>&1; then
  echo "error: podman not found on PATH." >&2
  exit 1
fi

# Prefer `podman compose` (v4+); fall back to the standalone `podman-compose`.
if podman compose version >/dev/null 2>&1; then
  compose() { podman compose "$@"; }
elif command -v podman-compose >/dev/null 2>&1; then
  compose() { podman-compose "$@"; }
else
  echo "error: need 'podman compose' (podman v4+) or 'podman-compose'." >&2
  exit 1
fi

cmd="${1:-gate}"; shift || true

case "$cmd" in
  gate)
    compose build test
    compose run --rm test   # runs the Containerfile CMD: typecheck + lint + test + build
    ;;
  test)
    compose build test
    compose run --rm test npm test
    ;;
  determinism)
    compose build test
    compose run --rm test npm run determinism
    ;;
  build)
    compose build preview
    cid="$(podman create openttd-web-preview)"
    rm -rf dist; mkdir -p dist
    podman cp "$cid":/usr/share/nginx/html/. ./dist
    podman rm "$cid" >/dev/null
    echo "built -> ./dist ($(find dist -type f | wc -l) files)"
    ;;
  preview)
    echo "serving http://localhost:8080  (Ctrl+C to stop)"
    compose up --build preview
    ;;
  dev)
    echo "dev server http://localhost:5173  (Ctrl+C to stop)"
    compose up --build dev
    ;;
  server)
    compose up --build server
    ;;
  shell)
    compose build test
    compose run --rm test sh
    ;;
  clean)
    compose down -v 2>/dev/null || true
    podman rmi -f openttd-web-ci openttd-web-preview 2>/dev/null || true
    echo "cleaned."
    ;;
  *)
    echo "usage: $0 {gate|test|determinism|build|preview|dev|server|shell|clean}" >&2
    exit 1
    ;;
esac
