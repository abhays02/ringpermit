import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn, execFile } from "node:child_process";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
const key = () => randomBytes(32).toString("hex");
const agent = key(),
  owner = key(),
  client = key();
const root = mkdtempSync("/tmp/ringpermit-");
const relay = "http://127.0.0.1:17411",
  server = "http://127.0.0.1:17412";
const children = [];
function launch(command, args, env) {
  const child = spawn(command, args, {
    env: { HOME: root, PATH: process.env.PATH, ...env },
    stdio: "inherit",
  });
  children.push(child);
}
async function request(url, token, body, status = 200) {
  const r = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    method: body ? "POST" : "GET",
    headers: {
      "A2A-Version": "1.0",
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.equal(r.status, status, url + " HTTP " + r.status);
  if (status === 200) return r.json();
}
async function ready(url) {
  for (let i = 0; i < 160; i++) {
    assert(
      children.every((c) => c.exitCode === null),
      "child exited",
    );
    try {
      await fetch(url, { redirect: "error" });
      return;
    } catch {
      await delay(250);
    }
  }
  throw Error("startup timeout");
}
const send = (text) => ({
  id: randomUUID(),
  jsonrpc: "2.0",
  method: "SendMessage",
  params: {
    message: { messageId: randomUUID(), role: "ROLE_USER", parts: [{ text }] },
  },
});
try {
  // Missing IDs must fail before discovery, without requiring a server or token.
  await new Promise((resolve, reject) =>
    execFile("./.local/client", [], { env: {}, timeout: 12000 }, (err, out, stderr) => {
      try {
        assert.equal(err?.code, 2);
        assert.equal(out, "");
        assert.match(stderr, /^Usage: client <relay-id>\s*$/);
        resolve();
      } catch (failure) {
        reject(failure);
      }
    }),
  );
  console.log("PASS client missing relay ID");
  launch("./.local/relay", [], {
    RINGPERMIT_DATA_DIR: root + "/data",
    RINGPERMIT_ADDR: relay.slice(7),
    RINGPERMIT_PUBLIC_URL: relay,
    RINGPERMIT_AGENT_TOKEN: agent,
    RINGPERMIT_OWNER_TOKEN: owner,
  });
  const discovery = relay + "/.well-known/agent-card.json";
  await ready(discovery);
  const card = await request(discovery);
  console.log(card.supportedInterfaces);
  assert.equal(card.supportedInterfaces[0].url, relay + "/a2a");
  assert(card.securitySchemes.agentBearer);
  await request(relay + "/a2a", null, send("Test"), 401);
  await request(relay + "/a2a", owner, send("Test"), 403);
  await request(relay + "/a2a", client, send("Test"), 401);
  if (process.argv.includes("--relay")) {
    console.log(await request(relay + "/a2a", agent, send("Test")));
  } else {
    launch(process.execPath, ["server.mjs"], {
      RP_AGENT: agent,
      RP_CLIENT: client,
      DO_NOT_TRACK: "1",
    });
    const path = server + "/api/.well-known/ringpermit/agent-card.json";
    await ready(path);
    await request(path, null, null, 401);
    await request(path, owner, null, 401);
    const info = await request(path, client);
    console.log(info.supportedInterfaces);
    const url = server + "/api/a2a/ringpermit";
    assert.equal(
      info.securitySchemes.client.httpAuthSecurityScheme.scheme,
      "Bearer",
    );
    assert.equal(info.supportedInterfaces[0].protocolVersion, "1.0");
    assert.equal(info.supportedInterfaces[0].url, url);
    await request(
      url,
      client,
      { ...send("request"), method: "CancelTask" },
      400,
    );
    await request(url, agent, send("request"), 401);
    await request(server + "/api/agents", client, null, 404);
    async function command(text) {
      const result = await request(url, client, send(text));

      assert(!result.error);
      assert.equal(result.result.task.status.state, "TASK_STATE_COMPLETED");
      return result.result.task.artifacts[0].parts[0].text;
    }
    const pending = await command("request");
    assert.match(pending, /TASK_STATE_INPUT_REQUIRED/);
    const id = pending.match(/relay-id=([a-z0-9-]+)/i)[1];
    const decision = relay + "/api/v1/requests/" + id + "/decision";
    await request(decision, agent, { decision: "approve" }, 403);
    await request(decision, owner, { decision: "reject" });
    assert.match(await command("status " + id), /TASK_STATE_REJECTED/);
    if (!process.argv.includes("--serve")) {
      // Replaying a terminal decision must never reopen the relay task.
      await request(decision, owner, { decision: "reject" }, 409);
      await request(decision, owner, { decision: "approve" }, 409);
      const reads = await Promise.all([command("status " + id), command("status " + id)]);
      for (const result of reads) {
        assert.equal(result, "relay-id=" + id + " TASK_STATE_REJECTED");
      }
    }
    const answer = await new Promise((resolve, reject) =>
      execFile(
        "./.local/client",
        [id],
        { env: { RP_CLIENT: client }, timeout: 12000 },
        (err, out) => (err ? reject(err) : resolve(out.trim())),
      ),
    );
    assert.equal(answer, "relay-id=" + id + " TASK_STATE_REJECTED");
    console.log("Go SDK verified", answer);
    console.log("PASS private A2A round trip");
    if (process.argv.includes("--serve")) {
      writeFileSync(root + "/client", client, { mode: 0o600, flag: "wx" });
      await new Promise((resolve) => {
        process.once("SIGINT", resolve);
        process.once("SIGTERM", resolve);
        children.forEach((c) => c.once("exit", resolve));
        console.log("A2A card", path, "Client token file", root + "/client");
      });
    }
  }
} finally {
  for (const child of children.reverse()) child.kill();
  await delay(350);
  rmSync(root, { recursive: true, force: true });
}
