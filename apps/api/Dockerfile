# Build stage
FROM public.ecr.aws/docker/library/node:24-alpine AS builder

RUN corepack enable && corepack prepare pnpm@10.20.0 --activate

WORKDIR /app

# Copy workspace config
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./

# Copy package.json files for dependency resolution
COPY apps/api/package.json ./apps/api/
COPY packages/domain/package.json ./packages/domain/

# Install all dependencies
RUN pnpm install --frozen-lockfile

# Copy source code
COPY apps/api ./apps/api
COPY packages/domain ./packages/domain

# Build domain package first (API depends on it)
WORKDIR /app/packages/domain
RUN pnpm build

# Build API
WORKDIR /app/apps/api
RUN pnpm build

# Source maps stage (for CI extraction only)
FROM builder AS sourcemaps
RUN mkdir -p /sourcemaps && find /app/apps/api/dist -name '*.map' -exec cp {} /sourcemaps/ \;

# Production stage
FROM public.ecr.aws/docker/library/node:24-alpine AS runner

RUN corepack enable && corepack prepare pnpm@10.20.0 --activate

WORKDIR /app

# Copy workspace config
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# Copy package.json files
COPY apps/api/package.json ./apps/api/
COPY packages/domain/package.json ./packages/domain/

# Install production dependencies only
RUN pnpm install --frozen-lockfile --prod

# Copy built artifacts
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY apps/api/drizzle ./apps/api/drizzle
COPY --from=builder /app/packages/domain/dist ./packages/domain/dist

WORKDIR /app/apps/api

ENV NODE_ENV=production
ENV NODE_OPTIONS="--max-old-space-size=256"
ENV PORT=3000

EXPOSE 3000

CMD ["sh", "-c", "node dist/database/migrate.js && exec node dist/main.js"]
