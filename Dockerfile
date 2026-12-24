FROM node:24.18.0-bookworm-slim AS base
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json ./server/
COPY shared/package.json ./shared/
COPY web/package.json ./web/

FROM base AS build
RUN npm ci
COPY shared/src ./shared/src
COPY web ./web
RUN npm run build

FROM base AS runtime
ENV NODE_ENV=production
RUN npm ci --workspace @dellivery/server --workspace @dellivery/shared --omit=dev
COPY --from=build /app/web/dist ./web/dist
COPY shared/src ./shared/src
COPY server/src/app.ts server/src/config.ts server/src/database.ts server/src/main.ts server/src/runtime.ts server/src/eval-*.ts server/src/ops-*.ts server/src/demo-poll.ts server/src/policy.ts server/src/reschedule.ts server/src/tms.ts ./server/src/
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT || 3000)+'/readyz',{signal:AbortSignal.timeout(4000)}).then(r=>{process.exitCode=r.ok?0:1}).catch(()=>{process.exitCode=1})"
CMD ["node", "server/src/main.ts"]
