FROM caddy:2.10.2-builder-alpine AS builder

ENV GOTOOLCHAIN=auto

RUN xcaddy build \
    --with github.com/mholt/caddy-ratelimit \
    --with github.com/ggicci/caddy-jwt@v1.3.0

FROM caddy:2.10.2-alpine

COPY --from=builder /usr/bin/caddy /usr/bin/caddy
