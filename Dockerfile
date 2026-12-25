# Build-time dependencies only; the release stage runs one native Go executable.
# Official multi-platform image digests verified from Docker Hub tag metadata.
# Refresh them deliberately after checking new releases and vulnerabilities.
FROM golang:1.27.5-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS build
WORKDIR /src
ENV CGO_ENABLED=0 GOTOOLCHAIN=local
COPY go.mod go.sum ./
RUN go mod download && go mod verify
COPY cmd ./cmd
COPY internal ./internal
COPY mobile/policy ./mobile/policy
COPY web ./web
RUN go build -buildvcs=false -mod=readonly -trimpath -ldflags="-s -w" -o /out/ringpermit ./cmd/ringpermit

FROM alpine:3.23@sha256:469c9ea410b9215eaee7976ba6c0639039b444be8e5d638f7abbada189971eb2 AS runtime
RUN apk add --no-cache ca-certificates su-exec \
    && addgroup -S -g 65532 ringpermit \
    && adduser -S -D -H -u 65532 -G ringpermit ringpermit \
    && mkdir -p /data \
    && chown 65532:65532 /data \
    && chmod 0700 /data
COPY --from=build /out/ringpermit /usr/local/bin/ringpermit
COPY --chmod=0755 deploy/container-entrypoint.sh /usr/local/bin/ringpermit-entrypoint
ENV PORT=8080 RINGPERMIT_DATA_DIR=/data
EXPOSE 8080
# Normally run non-root. Railway may start the entrypoint as root to initialize
# permissions on a new volume; the entrypoint drops privileges before exec.
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/ringpermit-entrypoint"]
