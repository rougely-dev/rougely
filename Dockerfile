# Rougely — single container running the web app and the live data API.
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps

COPY . .
RUN npm run build:web && npm run build:server

FROM node:22-alpine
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
CMD ["node", "server-dist/standalone.js"]
