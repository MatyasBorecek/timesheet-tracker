# Stint API image. Build from the repository root (the API is part of a pub workspace):
#   docker build -f apps/api/Dockerfile -t stint-api .
#   docker run -p 8080:8080 -e STINT_ENV=prod -e STINT_JWT_SECRET=<32+ random chars> \
#     -e STINT_CORS_ORIGINS=https://app.example.com -v stint-data:/data stint-api

FROM dart:stable AS build
WORKDIR /src

# Resolve first so the dependency layer is cached until a pubspec changes.
COPY pubspec.yaml pubspec.lock analysis_options.yaml ./
COPY packages/stint_core/pubspec.yaml packages/stint_core/pubspec.yaml
COPY apps/api/pubspec.yaml apps/api/pubspec.yaml
RUN dart pub get --enforce-lockfile

COPY packages/stint_core packages/stint_core
COPY apps/api apps/api
RUN dart pub get --offline --enforce-lockfile

# AOT-compile; `dart build cli` also bundles the sqlite3 native asset next to the binary.
RUN dart build cli -t apps/api/bin/server.dart -o /out

FROM debian:stable-slim AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates libsqlite3-0 \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --home-dir /data stint \
    && mkdir /data && chown stint /data

COPY --from=build /out/bundle/ /app/

ENV STINT_ENV=prod \
    STINT_HOST=0.0.0.0 \
    PORT=8080 \
    STINT_DB_PATH=/data/stint.db
USER stint
WORKDIR /app
VOLUME /data
EXPOSE 8080

# Liveness: GET /api/v1/health (no curl in the slim image; probe from the orchestrator).
ENTRYPOINT ["/app/bin/server"]
