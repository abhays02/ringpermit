set -eu
# Test the Android source with an intercepted URL connection before the TLS integration.
(
  classes=$(mktemp -d)
  trap 'rm -rf "$classes"' EXIT
  cmp Relay.java android/src/main/java/com/ringpermit/demo/Relay.java
  ../jdk/bin/javac -cp ../json-20240303.jar -d "$classes" RelayAuthTest.java android/src/main/java/com/ringpermit/demo/Relay.java
  ../jdk/bin/java -cp "$classes:../json-20240303.jar" com.ringpermit.demo.RelayAuthTest
)
export AGENT=$(openssl rand -hex 32) OWNER=$(openssl rand -hex 32)
export TESTPORT=$(python3 -c "import socket;s=socket.socket();s.bind(('127.0.0.1',0));print(s.getsockname()[1])")
export FLAG=$(mktemp)
node socket.mjs &
pid=$!
trap 'kill "$pid" || true; wait "$pid" || true; unlink "$FLAG"' EXIT
for i in $(seq 1 60); do if [ -s "$FLAG" ]; then break; fi; sleep .5; done
test -s "$FLAG"
timeout 50 python3 -u network.py
