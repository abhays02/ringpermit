#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")"
mkdir -p .local
here=$PWD
export HOME="$here/.local" GOCACHE=/workspace/rp-cache GOMODCACHE=/workspace/rp-mod/pkg/mod GOPROXY=off
(
 cd ../ringpermit
 /workspace/go/bin/go build -mod=readonly -o "$here/.local/client" "$here/client.go"
 /workspace/go/bin/go build -mod=readonly -o "$here/.local/relay" ./cmd/ringpermit
)
exec env -i PATH="$PATH" HOME="$HOME" node test.mjs "$@"
