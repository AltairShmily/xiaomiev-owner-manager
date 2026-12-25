FROM node:22-alpine AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.28.2 --activate

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json

RUN pnpm install --frozen-lockfile || pnpm install

COPY apps/server apps/server
COPY apps/web apps/web

RUN pnpm --filter @xiaomiev/web build && pnpm --filter @xiaomiev/server build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=18080
ENV DATA_DIR=/app/data
ENV WEB_DIST_DIR=/app/apps/web/dist

RUN apk add --no-cache tzdata wget && corepack enable && corepack prepare pnpm@10.28.2 --activate

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json

RUN pnpm --filter @xiaomiev/server install --prod --frozen-lockfile || pnpm --filter @xiaomiev/server install --prod

COPY --from=builder /app/apps/server/dist /app/apps/server/dist
COPY --from=builder /app/apps/web/dist /app/apps/web/dist

RUN mkdir -p /app/data

EXPOSE 18080

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -qO- http://127.0.0.1:18080/api/health || exit 1

CMD ["node", "apps/server/dist/index.js"]
