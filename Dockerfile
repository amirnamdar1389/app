FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:22-bookworm-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/* && groupadd --gid 1001 nodejs && useradd --uid 1001 --gid nodejs zirra
COPY --from=builder --chown=zirra:nodejs /app/.next/standalone ./
COPY --from=builder --chown=zirra:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=zirra:nodejs /app/public ./public
RUN mkdir -p /app/data/uploads && chown -R zirra:nodejs /app/data
USER zirra
EXPOSE 3000
VOLUME ["/app/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD curl -fsS http://localhost:3000/api/health || exit 1
CMD ["node", "server.js"]
