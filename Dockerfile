# syntax=docker/dockerfile:1.7
FROM node:26-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@12.16.1 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ENV NEXT_OUTPUT_MODE=standalone
ENV NODE_ENV=production
RUN MYSQL_HOST=build-only.invalid \
    MYSQL_PORT=3306 \
    MYSQL_USER=build_only \
    MYSQL_PASSWORD=build_only_placeholder \
    MYSQL_DATABASE=obaf_build \
    APP_URL=https://build-only.invalid \
    BETTER_AUTH_URL=https://build-only.invalid \
    BETTER_AUTH_SECRET=build-only-placeholder-secret-never-used-at-runtime \
    OBAF_MASTER_KEY_HEX="$(node -e "process.stdout.write('ab'.repeat(32))")" \
    CRON_SECRET=build-only-placeholder-cron-never-used-at-runtime \
    pnpm build

FROM node:26-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV NEXT_OUTPUT_MODE=standalone
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN groupadd --system --gid 1001 nodejs \
 && useradd --system --uid 1001 --gid nodejs obaf \
 && mkdir -p /app/storage/uploads /app/assets/fonts /app/drizzle/migrations \
 && chown -R obaf:nodejs /app/storage/uploads

# Application code & static assets stay root-owned (read-only to the non-root runtime user).
COPY --from=builder /app/public ./public
COPY --from=builder /app/assets/fonts ./assets/fonts
COPY --from=builder /app/drizzle/migrations ./drizzle/migrations
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
RUN rm -f /app/public/sw.js.map

USER obaf
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
