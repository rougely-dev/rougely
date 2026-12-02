# Rougely — single container running the web app and the live data API.
FROM oven/bun:1.2-alpine AS build
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
RUN bun run build:web && bun run build:server

FROM oven/bun:1.2-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080

COPY --from=build /app/dist ./dist
COPY --from=build /app/server-dist ./server-dist
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules

# The live data cache is written here, so the folder has to exist and be
# writable even when the platform mounts a read-only filesystem elsewhere.
RUN mkdir -p /app/.data/scrape-cache

EXPOSE 8080
CMD ["bun", "run", "server-dist/standalone.js"]
