# ==========================================
# Stage 1: Build the React Frontend SPA
# ==========================================
FROM node:22-alpine3.23 AS frontend-builder
WORKDIR /app/frontend

# Copy dependencies manifest
COPY frontend/package*.json ./
RUN npm install

# Copy source code and build production bundle
COPY frontend/ ./
RUN npm run build

# ==========================================
# Stage 2: Final Production Express Host
# ==========================================
FROM node:22-alpine3.23 AS final-runner
WORKDIR /app/backend

# Set production context
ENV NODE_ENV=production

# Postgres client binaries for the admin backup/restore endpoints.
#
# The pg npm driver speaks the wire protocol only; producing and reading a
# --format=custom archive needs pg_dump/pg_restore themselves. The major
# version must match the postgres:16-alpine server in docker-compose.yml —
# pg_restore refuses an archive from a newer major. Alpine drops old majors, so
# the base image is pinned to a release that still packages this one.
RUN apk add --no-cache postgresql16-client

# Copy backend dependencies manifest
COPY backend/package*.json ./
RUN npm install --only=production

# Copy backend source code
COPY backend/ ./

# Copy compiled frontend assets from Stage 1 into the designated serving folder
COPY --from=frontend-builder /app/frontend/dist /app/frontend/dist

# Ensure persistent uploads directory exists
RUN mkdir -p uploads/avatars

# Expose HTTP listener port
EXPOSE 5000

# Start Express server
CMD ["node", "src/index.js"]
