set -eu
export AGENT=$(openssl rand -hex 32) OWNER=$(openssl rand -hex 32)
export TESTPORT=$(python3 -c "import socket;s=socket.socket();s.bind(('127.0.0.1',0));print(s.getsockname()[1])")
export FLAG=$(mktemp)
node socket.mjs &
pid=$!
trap 'kill "$pid" || true; wait "$pid" || true; unlink "$FLAG"' EXIT
for i in $(seq 1 60); do if [ -s "$FLAG" ]; then break; fi; sleep .5; done
test -s "$FLAG"
timeout 160 python3 -u voice_test.py
