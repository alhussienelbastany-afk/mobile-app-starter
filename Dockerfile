# ---- 1. Build the Expo web bundle (static export) ----
FROM oven/bun:1-alpine AS build
RUN apk upgrade --no-cache
WORKDIR /app
# Install from the lockfile first so dependency layers stay cached across source edits.
COPY expo/package.json expo/bun.lock ./
RUN bun install --frozen-lockfile
COPY expo/ ./
ENV CI=1
ENV NODE_ENV=production
RUN bun run build && ls -la dist

# ---- 2. Serve the exported static site ----
FROM nginx:alpine
# The date keys the build cache so this layer installs today's OS fixes; AppJet keeps it current on deploy.
RUN echo "os-refresh 2026-12-24" && apk upgrade --no-cache \
 && mkdir -p /tmp/nginx \
 && chown -R 101:101 /tmp/nginx /usr/share/nginx/html
COPY deploy/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 3000
USER 101:101
CMD ["nginx", "-g", "daemon off;"]
