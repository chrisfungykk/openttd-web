# syntax=docker/dockerfile:1
#
# Local build / test / preview image for openttd-web (Vite 7 + TS strict + vitest).
# Multi-stage so one file serves every local workflow:
#   deps    -> node_modules (cached on package.json + lockfile)
#   ci      -> full source + toolchain; default CMD runs the CI gate
#   build   -> emits the production dist/
#   preview -> tiny nginx image serving the built static app (no node)
#
# Build a specific stage:  podman build --target ci      -t openttd-web-ci .
#                          podman build --target preview -t openttd-web-preview .
# Usually driven via podman-compose.yml / scripts/local.sh instead.

FROM docker.io/library/node:22-alpine AS deps
WORKDIR /app
# Only the manifest + lockfile, so this layer (the slow npm install) caches until
# dependencies actually change.
COPY package.json package-lock.json ./
RUN npm ci

# --- CI / test toolchain: source + node_modules ----------------------------
FROM deps AS ci
# node_modules already lives in the deps layer; .containerignore keeps it (and
# dist/, ref/, .git) out of the build context so this COPY stays small.
COPY . .
# Default command = the full local gate, identical to CI. Override to run a
# subset, e.g. `podman compose run --rm test npm run determinism`.
CMD ["sh", "-c", "npm run typecheck && npm run lint && npm test && npm run build"]

# --- Production build: emit dist/ ------------------------------------------
FROM ci AS build
RUN npm run build

# --- Static preview: serve the built dist with nginx -----------------------
# vite.config sets base:'./' (relative assets) and the app has no client-side
# routes, so nginx's default static config serves it as-is.
FROM docker.io/library/nginx:alpine AS preview
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
