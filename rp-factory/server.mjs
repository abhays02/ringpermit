import { InMemoryTaskStore } from "@mastra/server/a2a/store";
import { MastraFactory } from "@mastra/factory";
import { LibSQLFactoryStorage } from "@mastra/libsql";
import { Mastra } from "@mastra/core/mastra";
import { Agent } from "@mastra/core/agent";
import { MastraServer } from "@mastra/hono";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { randomUUID } from "node:crypto";

const { RP_AGENT, RP_CLIENT } = process.env;
if (
  ![RP_AGENT, RP_CLIENT].every((s) => /^[a-f0-9]{64}$/.test(s)) ||
  RP_AGENT === RP_CLIENT
)
  throw Error("Distinct disposable tokens required");
delete process.env.RP_AGENT;
delete process.env.RP_CLIENT;
const relay = "http://127.0.0.1:17411/a2a";
async function command({ prompt }) {
  const input = prompt.filter((m) => m.role === "user").at(-1)
    ?.content[0]?.text;
  const match = /^status ([0-9a-f]{32})$/.exec(input);
  if (input !== "request" && !match) return "Use request or status <relay-id>";
  const method = match ? "GetTask" : "SendMessage";
  const params = match
    ? { id: match[1] }
    : {
        message: {
          messageId: randomUUID(),
          role: "ROLE_USER",
          parts: [
            {
              text: "Synthetic RingPermit staging review only. No deployment.",
            },
          ],
        },
      };
  const id = randomUUID();
  const r = await fetch(relay, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(4000),
    headers: {
      Authorization: "Bearer " + RP_AGENT,
      "Content-Type": "application/json",
      "A2A-Version": "1.0",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  if (!r.ok) throw Error("Relay unavailable");
  const rpc = await r.json();
  if (rpc.id !== id || rpc.error) throw Error("Relay failed");
  const task = match ? rpc.result : rpc.result.task;
  return "relay-id=" + task.id + " " + task.status.state;
}
// Deterministic local language-model adapter. No hosted inference or shell.
const model = {
  specificationVersion: "v2",
  provider: "local",
  modelId: "rp-commands",
  supportedUrls: {},
  async doGenerate(opts) {
    return {
      content: [{ type: "text", text: await command(opts) }],
      finishReason: "stop",
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      warnings: [],
    };
  },
};
const ringpermit = new Agent({
  id: "ringpermit",
  name: "RingPermit",
  instructions: "Request a synthetic RingPermit review or read its state.",
  model,
});
const factory = new MastraFactory({
  storage: new LibSQLFactoryStorage({ url: ":memory:" }),
  auth: null,
  mcp: false,
  integrations: [],
  publicUrl: "http://127.0.0.1:17412",
});
await factory.migrate();
const args = await factory.prepare();
const mastra = new Mastra({ ...args, agents: { ...args.agents, ringpermit } });
await factory.finalize();
console.log("Factory agents", Object.keys(mastra.listAgents()));
const app = new Hono();
app.use("*", async (c, next) => {
  if (c.req.header("host") !== "127.0.0.1:17412" || c.req.header("origin"))
    return c.text("Forbidden", 403);
  if (c.req.header("authorization") !== "Bearer " + RP_CLIENT)
    return c.text("Unauthorized", 401);
  if (
    ![
      "GET /api/.well-known/ringpermit/agent-card.json",
      "POST /api/a2a/ringpermit",
    ].includes(c.req.method + " " + c.req.path)
  )
    return c.notFound();
  if (c.req.header("a2a-version") !== "1.0")
    return c.text("A2A 1.0 required", 400);
  if (c.req.method === "POST") {
    const body = await c.req.raw
      .clone()
      .json()
      .catch(() => null);
    const msg = body?.params?.message;
    if (
      msg?.role !== "ROLE_USER" ||
      msg.parts?.length !== 1 ||
      typeof msg.parts[0]?.text !== "string" ||
      msg.parts[0].text.length > 100 ||
      Object.keys(msg).some(
        (k) => !["role", "parts", "messageId"].includes(k),
      ) ||
      Object.keys(msg.parts[0]).some((k) => k !== "text")
    )
      return c.text("Only one text command allowed", 400);
    if (
      body.method !== "SendMessage" ||
      Object.keys(body.params ?? {}).join() !== "message"
    )
      return c.text("Unsupported", 400);
  }
  await next();
  if (c.req.method === "GET" && c.res.ok) {
    const card = await c.res.json();
    card.supportedInterfaces = card.supportedInterfaces.filter(
      (i) => i.protocolVersion === "1.0",
    );
    card.capabilities = { streaming: false, pushNotifications: false };
    card.securitySchemes = {
      client: { httpAuthSecurityScheme: { scheme: "Bearer" } },
    };
    card.securityRequirements = [{ schemes: { client: {} } }];
    card.skills = [
      {
        id: "review",
        name: "Staging review",
        description: "request or status <relay-id>",
        tags: ["approval"],
      },
    ];
    c.res = Response.json(card);
  }
});
const adapter = new MastraServer({
  app,
  mastra,
  taskStore: new InMemoryTaskStore(),
});
await adapter.init();
serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 17412 });
