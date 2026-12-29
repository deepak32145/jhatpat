FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
# Built into the page, so it must be known at build time.
ARG VITE_MAP_TILE_URL=
ARG VITE_GOOGLE_MAPS_KEY=
RUN npm run build

FROM nginxinc/nginx-unprivileged:stable-alpine
ENV NGINX_ENVSUBST_FILTER=^(IDENTITY|COMMERCE|REALTIME)_UPSTREAM$|^REAL_IP_FROM$ \
    REAL_IP_FROM=127.0.0.1
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
