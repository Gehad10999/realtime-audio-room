# Build stage
FROM node:22-alpine AS build

WORKDIR /app

COPY backend/package.json backend/package-lock.json ./

RUN npm ci

COPY backend/tsconfig.json ./tsconfig.json
COPY backend/src ./src

RUN npm run build


# Production dependencies stage
FROM node:22-alpine AS production-deps

WORKDIR /app

COPY backend/package.json backend/package-lock.json ./

RUN npm ci --omit=dev


# Runtime stage
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8000

COPY --from=production-deps /app/node_modules ./node_modules
COPY --from=production-deps /app/package.json ./package.json
COPY --from=build /app/dist ./dist

EXPOSE 8000

CMD ["node", "dist/server.js"]
