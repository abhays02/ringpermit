#!/bin/sh
set -eu
# Only the dedicated /data directory may be initialized by a root entrypoint.
# Never follow a symbolic link or recursively change mounted user files.
# In the normal non-root case there is no privilege transition.
: "${RINGPERMIT_DATA_DIR:=/data}"
if [ "$(id -u)" = 0 ]; then
  if [ "$RINGPERMIT_DATA_DIR" != /data ] || [ -L /data ] || [ ! -d /data ]; then
    echo 'Refusing privileged startup: expected dedicated /data directory' >&2
    exit 1
  fi
  chown 65532:65532 /data
  chmod 0700 /data
  exec su-exec 65532:65532 /usr/local/bin/ringpermit "$@"
fi
if [ -L "$RINGPERMIT_DATA_DIR" ] || [ ! -d "$RINGPERMIT_DATA_DIR" ] || [ ! -w "$RINGPERMIT_DATA_DIR" ]; then
  echo 'RingPermit data directory must exist and be writable by runtime UID' >&2
  exit 1
fi
exec /usr/local/bin/ringpermit "$@"
