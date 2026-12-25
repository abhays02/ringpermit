#!/usr/bin/env python3
"""Independent local alpha smoke test. Only synthetic payloads; no network calls
except to the disposable 127.0.0.1 listener. Pass a verified built binary."""
import concurrent.futures
import json
import os
import pathlib
import secrets
import socket
import stat
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

binary = pathlib.Path(sys.argv[1]).resolve()
assert binary.is_file(), "Provide the path to the built RingPermit binary"
owner = secrets.token_hex(32)
agent = secrets.token_hex(32)
with socket.socket() as probe:
    probe.bind(("127.0.0.1", 0))
    port = probe.getsockname()[1]
base = f"http://127.0.0.1:{port}"
# Do not use system proxies for the loopback-only test.
client = urllib.request.build_opener(urllib.request.ProxyHandler({}))

def request(method, path, token=None, payload=None, key=None, extra=None):
    headers = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    if key:
        headers["Idempotency-Key"] = key
    if extra:
        headers.update(extra)
    body = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        body = json.dumps(payload).encode()
    req = urllib.request.Request(base + path, body, headers, method=method)
    try:
        with client.open(req, timeout=5) as resp:
            return resp.status, json.loads(resp.read())
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read())

def expect(method, path, want, token=None, payload=None, key=None, extra=None):
    c, result = request(method, path, token, payload, key, extra)
    assert c == want, f"{method} {path}: expected {want}, got {c}"
    return result

with tempfile.TemporaryDirectory(prefix="ringpermit-smoke-") as private:
    os.chmod(private, 0o700)
    env = dict(os.environ)
    env.update({
        "RINGPERMIT_OWNER_TOKEN": owner, "RINGPERMIT_AGENT_TOKEN": agent,
        "RINGPERMIT_DATA_DIR": private,
        "RINGPERMIT_ADDR": f"127.0.0.1:{port}",
        "RINGPERMIT_PUBLIC_URL": base,
    })
    def start():
        p = subprocess.Popen([str(binary)], env=env,
                             stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            if p.poll() is not None:
                raise AssertionError("Relay exited during startup")
            try:
                c, body = request("GET", "/readyz")
                if c == 200:
                    assert body["phone_delivery"] == "not_configured"
                    return p
            except (OSError, ValueError):
                time.sleep(0.05)
        p.terminate()
        p.wait(timeout=8)
        raise AssertionError("Relay was not ready")
    def stop(p):
        p.terminate()
        try:
            p.wait(timeout=8)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait(timeout=5)
        p.stderr.close()

    p = start()
    try:
        routes = "/api/v1/requests"
        payload = {"title":"Approve staging draft?", "description":"synthetic", "expires_in_seconds":120}
        expect("POST", routes, 401, payload=payload, key="1")
        expect("POST", routes, 403, owner, payload, "1")
        first = expect("POST", routes, 201, agent, payload, "1")
        rid = first["id"]
        assert first["state"] == "pending"
        repeated = expect("POST", routes, 201, agent, payload, "1")
        assert repeated["id"] == rid
        expect("POST", routes, 409, agent, {**payload, "title":"changed"}, "1")
        expect("POST", f"{routes}/{rid}/decision", 403, agent, {"decision":"approve"})
        expect("GET", f"{routes}/{rid}", 401)
        expect("GET", routes, 403, agent)
        expect("GET", f"{routes}/{rid}", 403, agent, extra={"Sec-Fetch-Site":"cross-site"})
        expect("POST", routes, 400, agent, {**payload, "unknown":True}, "2")
        expect("POST", routes, 400, agent, {**payload, "expires_in_seconds":99999999}, "3")
        expect("POST", routes, 400, agent, {**payload, "description":"x"*16000}, "4")
        print("PASS auth separation, cross-site guard, bounds, idempotency")
        def decide(decision):
            return request("POST", f"{routes}/{rid}/decision", owner, {"decision":decision})
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            decisions = list(pool.map(decide, ("approve", "reject")))
        assert sorted(c for c,_ in decisions) == [200,409], "Only one concurrent decision is authoritative"
        final = expect("GET", f"{routes}/{rid}", 200, agent)
        winning = next(body for c,body in decisions if c==200)
        assert final["state"] == winning["state"]
        assert final["state"] in ("approved","rejected")
        # Use a separate request to prove cancel/expiry cannot be approved.
        cancelled = expect("POST", routes, 201, agent, payload, "5")["id"]
        expect("POST", f"{routes}/{cancelled}/cancel", 200, agent)
        expect("POST", f"{routes}/{cancelled}/decision", 409, owner, {"decision":"approve"})
        short = expect("POST", routes, 201, agent, {**payload, "expires_in_seconds":5}, "6")["id"]
        # Verify real filesystem state mode, not just a store mock.
        path = pathlib.Path(private) / "state.json"
        assert stat.S_IMODE(path.stat().st_mode) == 0o600
        assert owner not in path.read_text() and agent not in path.read_text()
        print("PASS one-time concurrent decision; cancel; private state permissions")
    finally:
        stop(p)
    time.sleep(5.1)
    p = start()
    try:
        assert expect("GET", f"{routes}/{rid}", 200, agent)["state"] == winning["state"]
        assert expect("GET", f"{routes}/{short}", 200, agent)["state"] == "expired"
        expect("POST", f"{routes}/{short}/decision", 409, owner, {"decision":"approve"})
        print("PASS state survives restart; expiry never becomes approval")
        card = expect("GET", "/.well-known/agent-card.json", 200)
        assert card["name"] == "RingPermit"
        # Only check transport auth here; SDK client lifecycle is tested separately.
        expect("POST", "/a2a", 401, payload={})
        expect("POST", "/mcp", 401, payload={})
        print("PASS truthful A2A discovery endpoint and unauthenticated protocol rejection")
    finally:
        stop(p)
print("All local synthetic smoke checks passed.")
