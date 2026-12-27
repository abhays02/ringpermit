import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const agent = 'test-only-agent-token-aaaaaaaaaaaaaaaa';
const owner = 'test-only-owner-token-bbbbbbbbbbbbbbbb';
function setup(persist, bindings = { RINGPERMIT_AGENT_TOKEN: agent, RINGPERMIT_OWNER_TOKEN: owner }) {
  const config=convertV4MiniflareOptions({
    name:'ringpermit-edge-test',
    modules: true, scriptPath: '.test-dist/index.mjs',
    compatibilityDate: '2025-10-01',
    durableObjects: { RELAY: { className: 'RingPermitStore', useSQLite: true } },
    bindings,
  });
  config.telemetry={enabled:false};
  if(persist)config.resourcePersistencePath=persist;
  return new Miniflare(config);
}
async function api(mf, path, { token, method = 'GET', payload, key, raw } = {}) {
  const headers = {};
  if (token) headers.authorization = 'Bearer ' + token;
  if (key) headers['idempotency-key'] = key;
  if (payload !== undefined || raw !== undefined) headers['content-type'] = 'application/json';
  const response = await mf.dispatchFetch('https://ringpermit.test' + path, {
    method, headers, body: raw ?? (payload === undefined ? undefined : JSON.stringify(payload)),
  });
  const body = await response.json();
  return { status: response.status, body, headers: response.headers };
}
async function create(mf, key, overrides = {}) {
  return api(mf, '/api/v1/requests', { token: agent, method: 'POST', key,
    payload: { title: 'Approve staging?', description: 'Synthetic test', expires_in_seconds: 30, ...overrides },
  });
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
test('real SQLite DO persistent lifecycle, idempotency, auth, replay, expiry and concurrency', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'ringpermit-edge-'));
  let mf = setup(dir);
  t.after(async () => { await mf.dispose(); await rm(dir, { recursive: true, force: true }); });
  const health = await api(mf, '/healthz');
  assert.equal(health.status, 200);
  assert.equal(health.body.phone_delivery, 'not_configured');
  assert.match(health.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal((await api(mf, '/api/v1/requests')).status, 401);
  assert.equal((await api(mf, '/api/v1/requests', { token: agent })).status, 403);
  assert.equal((await api(mf, '/api/v1/requests', { token: owner, method: 'POST', key: 'x', payload: { title: 'x' } })).status, 403);
  assert.equal((await create(mf, 'missing-bad', { title: '' })).status, 400);
  assert.equal((await api(mf, '/api/v1/requests', { token: agent, method: 'POST', key: 'dup', raw: '{"title":"x","title":"y"}' })).status, 400);
  assert.equal((await api(mf, '/api/v1/requests', { token: agent, method: 'POST', key: 'oversized', raw: JSON.stringify({ title: 'x'.repeat(20000) }) })).status, 413);
  const initial = await create(mf, 'stable');
  assert.equal(initial.status, 201);
  const id = initial.body.id;
  assert.equal(initial.body.state, 'pending');
  assert.equal((await create(mf, 'stable')).body.id, id);
  assert.equal((await create(mf, 'stable', { description: 'changed' })).status, 409);
  assert.equal((await api(mf, '/api/v1/requests/' + id + '/decision', { token: agent, method: 'POST', payload: { decision: 'approve' } })).status, 403);
  assert.equal((await api(mf, '/api/v1/requests/' + id + '/decision', { token: owner, method: 'POST', raw: '{"decision":"reject","Decision":"approve"}' })).status, 400);
  const settlement = await Promise.all(['approve', 'reject'].map(decision => api(mf, '/api/v1/requests/' + id + '/decision', {
    token: owner, method: 'POST', payload: { decision },
  })));
  assert.deepEqual(settlement.map(r => r.status).sort(), [200,409]);
  const winner = settlement.find(r => r.status === 200).body.state;
  assert.equal((await api(mf, '/api/v1/requests/' + id, { token: agent })).body.state, winner);
  assert.equal((await api(mf, '/api/v1/requests/' + id + '/cancel', { token: agent, method: 'POST' })).status, 409);
  const co = await Promise.all([create(mf, 'concurrent'), create(mf, 'concurrent')]);
  assert.equal(co[0].body.id, co[1].body.id);
  const cancelled = await api(mf, '/api/v1/requests/' + co[0].body.id + '/cancel', { token: agent, method: 'POST' });
  assert.equal(cancelled.body.state, 'cancelled');
  const expiration = await create(mf, 'expiry', { expires_in_seconds: 5 });
  assert.equal(expiration.status, 201);
  await pause(5100);
  assert.equal((await api(mf, '/api/v1/requests/' + expiration.body.id + '/decision', { token: owner, method: 'POST', payload: { decision: 'approve' } })).status, 409);
  const expired = await api(mf, '/api/v1/requests/' + expiration.body.id, { token: agent });
  assert.equal(expired.body.state, 'expired');
  assert.equal(expired.body.decision, undefined);
  await mf.dispose();
  mf = setup(dir);
  const restored=await api(mf, '/api/v1/requests/' + id, { token: agent });
  assert.equal(restored.status,200,JSON.stringify(restored.body));
  assert.equal(restored.body.state,winner);
  assert.equal((await create(mf, 'stable')).body.id, id);
  assert.equal((await api(mf, '/api/v1/requests?limit=2&offset=0', { token: owner })).body.length, 2);
  assert.equal((await api(mf, '/api/v1/requests?limit=1001', { token: owner })).status, 400);
  assert.equal((await api(mf, '/a2a', { token: agent, method: 'POST' })).status, 501);
});
test('fails closed if deployment credentials missing or identical', async t => {
  const mf=setup(false,{RINGPERMIT_AGENT_TOKEN: agent,RINGPERMIT_OWNER_TOKEN: agent});
  t.after(()=>mf.dispose());
  assert.equal((await api(mf,'/readyz')).status,503);
  assert.equal((await api(mf,'/api/v1/requests',{token:agent})).status,503);
});
test('official MCP client calls same persisted lifecycle, no owner action tool', async t => {
  const mf = setup(false);
  t.after(() => mf.dispose());
  const opts={requestInit:{headers:{authorization:'Bearer '+agent}},fetch:(input,init)=>mf.dispatchFetch(input,init)};
  const transport=new StreamableHTTPClientTransport(new URL('https://ringpermit.test/mcp'),opts);
  const client=new Client({name:'edge-integration',version:'0.1.0'});
  t.after(()=>client.close());
  await client.connect(transport);
  const list=await client.listTools();
  assert.deepEqual(list.tools.map(x=>x.name).sort(),['cancel_request','get_status','request_approval']);
  const called=await client.callTool({name:'request_approval',arguments:{idempotency_key:'mcp-test',title:'Check staging',expires_in_seconds:60}});
  assert.equal(called.isError || false,false);
  const result=called.structuredContent;
  assert.equal(result.state,'pending');
  assert.equal((await api(mf,'/api/v1/requests/'+result.id,{token:agent})).body.state,'pending');
  assert.equal((await api(mf,'/api/v1/requests/'+result.id+'/decision',{token:owner,method:'POST',payload:{decision:'reject'}})).status,200);
  const get=await client.callTool({name:'get_status',arguments:{id:result.id}});
  assert.equal(get.structuredContent.state,'rejected');
});

test('authenticated rate limit survives traffic and isolates owner budget; cross-origin fails closed', async t => {
  const mf=setup(false);
  t.after(()=>mf.dispose());
  const initial=await create(mf,'rate-key');
  assert.equal(initial.status,201);
  const id=initial.body.id;
  const forbidden=await mf.dispatchFetch('https://ringpermit.test/api/v1/requests/'+id,{
    headers:{authorization:'Bearer '+agent, origin:'https://not-ringpermit.invalid'}
  });
  assert.equal(forbidden.status,403);
  await forbidden.arrayBuffer();
  const ownerMcp=await api(mf,'/mcp',{token:owner,method:'POST',payload:{jsonrpc:'2.0',id:1,method:'tools/list'}});
  assert.equal(ownerMcp.status,403);
  let denied;
  // At most one wall-clock minute boundary can be crossed in a local burst.
  for(let n=1;n<=240;n++){
    const get=await api(mf,'/api/v1/requests/'+id,{token:agent});
    if(get.status===429){denied=get;break;}
    assert.equal(get.status,200,`request ${n}: ${JSON.stringify(get.body)}`);
  }
  assert.ok(denied,"rate limit was not enforced");
  assert.equal(denied.headers.get('retry-after'),'60');
  assert.equal((await api(mf,'/api/v1/requests/'+id+'/decision',{token:owner,method:'POST',payload:{decision:'reject'}})).status,200);
});
