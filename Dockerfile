# oneSCM Handbook Studio – ein Container für API und Web-UI
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY e2e/package.json e2e/
# ohne Installationsskripte und ohne C++-Werkzeuge: better-sqlite3 bringt seine Binärdateien in prebuilds/ mit (Etappe 119/124)
RUN npm ci --workspace apps/server --workspace apps/web --include-workspace-root --ignore-scripts
COPY . .
# nicht hochgezogene Abhängigkeiten liegen unter apps/server/node_modules (Verzeichnis immer anlegen, damit COPY gelingt)
RUN npm run build && npm prune --omit=dev --workspace apps/server --workspace apps/web && mkdir -p apps/server/node_modules

FROM node:22-bookworm-slim
# Version aus der Release-Pipeline (ADR-031); ohne Angabe gilt die Version aus package.json
ARG APP_VERSION=""
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data APP_VERSION=${APP_VERSION}
# git für Quellverbindungen (ADR-022)
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./
COPY --from=build /app/apps/server/package.json apps/server/
COPY --from=build /app/apps/server/node_modules apps/server/node_modules
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/server/migrations apps/server/migrations
COPY --from=build /app/apps/server/assets apps/server/assets
COPY --from=build /app/apps/web/dist apps/web/dist
COPY --from=build /app/openapi openapi
COPY --from=build /app/traceability traceability
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK CMD node -e "fetch('http://localhost:3000/api/v1/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/server/dist/index.js"]
