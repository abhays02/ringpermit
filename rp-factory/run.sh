#!/bin/sh
set -eu
umask 077
unset CDPATH
cd "$(dirname "$0")"
here=$(pwd -P)
mkdir -p .local

# Prefer the combined checkout. Also support the original standalone layout.
root="$here/.."
if [ ! -f "$root/go.mod" ]; then
  root="$root/ringpermit"
fi
if ! grep -qx 'module github.com/abhays02/ringpermit' "$root/go.mod" ||
   [ ! -d "$root/cmd/ringpermit" ]; then
  echo 'Expected the RingPermit Go module in .. or ../ringpermit' >&2
  exit 1
fi

(
  cd "$root"
  export GOWORK=off GOPROXY=off GOTOOLCHAIN=local
  go build -mod=readonly -o "$here/.local/client" "$here/client.go"
  go build -mod=readonly -o "$here/.local/relay" ./cmd/ringpermit
)
exec env -i PATH="$PATH" HOME="$here/.local" node test.mjs "$@"
