# Street Arena game server (Express + Colyseus). Build context: repository root.
#   docker build -f apps/server/Dockerfile -t street-arena-server .

# ---- build ---------------------------------------------------------------------
FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/client/package.json apps/client/
RUN npm ci --workspace @street-arena/server --workspace @street-arena/shared --ignore-scripts

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/server apps/server
RUN npx --workspace @street-arena/server prisma generate \
 && npm run build --workspace @street-arena/server

# ---- runtime -------------------------------------------------------------------
FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl tini && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/client/package.json apps/client/
RUN npm ci --workspace @street-arena/server --omit=dev --ignore-scripts && npm cache clean --force

COPY apps/server/prisma apps/server/prisma
RUN npx --workspace @street-arena/server prisma generate
COPY --from=build /app/apps/server/dist apps/server/dist

WORKDIR /app/apps/server
USER node
EXPOSE 2567
ENTRYPOINT ["/usr/bin/tini", "--"]
# Migrations run as a release step (fly.toml / railway.json). Set RUN_MIGRATIONS=true to run them on boot instead.
CMD ["sh", "-c", "if [ \"$RUN_MIGRATIONS\" = \"true\" ]; then npx prisma migrate deploy; fi && exec node --enable-source-maps dist/index.js"]
