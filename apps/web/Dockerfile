# Stint web image: Angular production build served by nginx, which also proxies /api (incl. the
# WebSocket on /api/v1/ws) to the `api` service. Build context is apps/web:
#   docker build -t stint-web apps/web
# The generated API client is committed, so the contract is not needed at build time.

FROM node:24-alpine AS build
WORKDIR /web
# Install first so the dependency layer is cached until the lockfile changes.
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY security-headers.conf /etc/nginx/security-headers.conf
COPY --from=build /web/dist/web/browser /usr/share/nginx/html
EXPOSE 8080
# `api` is resolved at request time (Docker DNS), so the web container survives API restarts.
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=5 \
  CMD wget -q --spider http://127.0.0.1:8080/healthz || exit 1
