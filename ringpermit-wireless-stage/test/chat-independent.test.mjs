import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const owner = "fixture-owner-token-"+crypto.randomUUID();
const agent = "fixture-agent-token-"+crypto.randomUUID();
const pathAgent = "chat-agent";
const pathHuman = "chat";
const uuid = id => /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);
const ok = (r, msg) => assert.ok(r.status >= 200 && r.status < 300, msg ?? (r.status+" "+JSON.stringify(r.body)));
const exact = (r, status) => assert.equal(r.status, status, JSON.stringify(r.body));
const denied = (r, statuses=[401,403]) => assert.ok(statuses.includes(r.status), r.status+" "+JSON.stringify(r.body));

async function fixture(t, persistent=false){
 const dir = persistent ? await mkdtemp(join(tmpdir(),"rp-chat-independent-")) : undefined;
 let count = 0;
 const launch = () => {
  const cfg = convertV4MiniflareOptions({
   name: "ringpermit-chat-independent", modules: true, host:"127.0.0.1",
   scriptPath: ".test-dist/index.mjs", compatibilityDate: "2025-10-01",
   durableObjects: { RELAY: { className: "RingPermitStore", useSQLite: true } },
   bindings: { RINGPERMIT_AGENT_TOKEN: agent, RINGPERMIT_OWNER_TOKEN: owner },
   outboundService: async () => { count++; throw new Error("No outbound service allowed in independent fixture"); }
  });
  cfg.telemetry={enabled:false};
  if(dir) cfg.resourcePersistencePath=dir;
  return new Miniflare(cfg);
 };
 let mf=launch();
 t.after(async()=>{await mf.dispose(); if(dir) await rm(dir,{recursive:true,force:true}); assert.equal(count,0,"Unexpected outbound fetch");});
 async function api(path, token, data={}, headers={}, method="POST", raw){
  const response = await mf.dispatchFetch("https://ringpermit.test"+path,{
   method,headers:{...(token?{Authorization:"Bearer "+token}:{}),...(method==="POST"?{"Content-Type":"application/json"}:{}),...headers},
   ...(method==="POST"?{body:raw===undefined?JSON.stringify(data):raw}:{})
  });
  let body;
  try{body=await response.json()}catch{body=null}
  return {status:response.status,body,headers:response.headers};
 }
 const mobile=(route,key,data={},headers={},raw)=>api("/mobile/"+route,key,data,headers,"POST",raw);
 const pair=async()=>{
  const invite=await mobile("invite",owner); ok(invite);
  const paired=await mobile("pair",invite.body.code); ok(paired);
  return paired.body.secret;
 };
 const restart=async()=>{ await mf.dispose(); mf=launch(); };
 return {api,mobile,pair,restart};
}
const state={op:"status"};
const enable={op:"enable",expected_revision:0};
const disable={op:"disable",expected_revision:1};
function send(conversation_id,client_event_id,text,kind="text"){
 return {op:"send",conversation_id,client_event_id,kind,text};
}
const list=(conversation_id,after=0,limit=50)=>({op:"list",conversation_id,after,limit});

test("01 auth / explicit opt-in / strict payload / stable ID",async t=>{
 const {mobile,pair}=await fixture(t);
 denied(await mobile(pathAgent,undefined,state));
 denied(await mobile(pathAgent,owner,state));
 denied(await mobile(pathAgent,"bad-token",state));
 exact(await mobile(pathAgent,agent,state),409);
 const p=await pair();
 const h=d=>mobile(pathHuman,p,d);
 const a=d=>mobile(pathAgent,agent,d);
 denied(await mobile(pathHuman,owner,state));
 denied(await mobile(pathHuman,agent,state));
 denied(await mobile(pathHuman,undefined,state));
 denied(await mobile(pathHuman,p,state,{Origin:"https://foreign.invalid"}));
 denied(await mobile(pathAgent,agent,state,{"Sec-Fetch-Site":"cross-site"}));
 const ds=await h(state);ok(ds);assert.deepEqual(ds.body,{enabled:false,conversation_id:null,revision:0});
 exact(await a(enable),403);
 exact(await a(disable),403);
 const on=await h(enable);ok(on);assert.equal(on.body.enabled,true);assert.ok(uuid(on.body.conversation_id));
 const c=on.body.conversation_id;
 assert.equal((await h({...enable,expected_revision:1})).body.conversation_id,c);
 assert.equal((await a(state)).body.conversation_id,c);
 const valid=send(c,"test-id","hello");
 for (const invalid of [
  {...valid,actor:"agent"},{...valid,role:"owner"},{...valid,kind:"approval"},
  {...valid,kind:"call_request",text:"+10000000000"},{...valid,text:"    "},
  {...valid,text:"😊".repeat(201)},{...valid,text:"\u0000"}, {...valid,text:"\ud800"},
  {...valid,client_event_id:"bad key"},{...valid,client_event_id:"a".repeat(65)},
  {...valid,client_event_id:""},{...valid,text:42},
  {...valid,conversation_id:12}, {op:"unexpected"},{op:"status",extra:1}
 ]) exact(await h(invalid),400);
 exact(await mobile(pathHuman,p,{}, {}, '{"op":"status","OP":"status"}'),400);
 exact(await mobile(pathHuman,p,{}, {}, '{"op":"status","bad":'),400);
 exact(await mobile(pathHuman,p,{}, {"Content-Type":"text/plain"}),415);
 const oversize=await mobile(pathHuman,p,{}, {}, JSON.stringify({...valid,text:"x".repeat(17000)}));exact(oversize,413);
 const max=await h(send(c,"emojis","😊".repeat(200)));ok(max);assert.equal(max.body.message.text,"😊".repeat(200));
 exact(await a(send(crypto.randomUUID(),"bad-conversation","none")),409);
 assert.match(max.headers.get("cache-control"),/no-store/);
});

test("02 concurrent replay / role separation / exact text / restart / paging",async t=>{
 const {mobile,pair,restart}=await fixture(t,true);
 const p=await pair(),h=d=>mobile(pathHuman,p,d),a=d=>mobile(pathAgent,agent,d);
 const c=(await h(enable)).body.conversation_id;
 const text="\u0928\u092e\u0938\u094d\u0924\u0947  hello <img src=x onerror=alert(1)> — literal";
 const first=send(c,"same-id",text);
 const results=await Promise.all([a(first),a(first),a(first)]);
 for (const r of results)ok(r);
 assert.deepEqual(results.map(r=>r.body.duplicate).sort(),[false,true,true]);
 assert.equal(new Set(results.map(r=>r.body.message.seq)).size,1);
 const initial=results[0].body.message;
 assert.equal(initial.seq,1);
 assert.equal(initial.actor,"agent"); assert.equal(initial.text,text);
 exact(await a({...first,text:"changed"}),409);
 const overlap=await h(send(c,"same-id","human has own role"));
 if(overlap.status===409) assert.equal((await a(first)).body.message.actor,"agent");
 else {ok(overlap);assert.equal(overlap.body.message.actor,"human");assert.notEqual(overlap.body.message.seq,initial.seq);}
 const t2=await h(send(c,"h-2","human response"));ok(t2);assert.equal(t2.body.message.actor,"human");
 const t3=await a(send(c,"a-2","more"));ok(t3);assert.equal(t3.body.message.actor,"agent");
 const all=await a(list(c));ok(all);const before=all.body.items;
 assert.equal(before.filter(x=>x.actor==="agent"&&x.client_event_id==="same-id").length,1);
 assert.equal(before.find(x=>x.seq===1).text,text);
 assert.deepEqual(before.map(x=>x.seq),before.map((_,i)=>i+1));
 for(const m of before){ assert.equal(m.conversation_id,c); assert.ok(Number.isSafeInteger(m.created_at) && m.created_at>0 && m.created_at<=Date.now()+1000, JSON.stringify(m)); }
 const page=await h(list(c,0,2));ok(page);assert.equal(page.body.items.length,2);assert.equal(page.body.has_more,true);
 assert.equal(page.body.next_after,2);
 const later=await h(list(c,page.body.next_after,50));ok(later);assert.equal(later.body.has_more,false);
 assert.deepEqual(page.body.items.concat(later.body.items),before);
 for(const params of [{...list(c),after:-1},{...list(c),after:1.1},{...list(c),limit:0},{...list(c),limit:51},{...list(c),limit:"2"},{...list(c),unknown:true}]) exact(await h(params),400);
 const empty=await h(list(c,before.at(-1).seq));ok(empty);assert.deepEqual(empty.body.items,[]);assert.equal(empty.body.has_more,false);
 await restart();
 assert.equal((await h(state)).body.conversation_id,c);
 assert.deepEqual((await a(list(c))).body.items,before);
 const old=await a(first);ok(old);assert.equal(old.body.duplicate,true);assert.deepEqual(old.body.message,initial);
 const next=await h(send(c,"resume","after restart"));ok(next);assert.equal(next.body.message.seq,before.at(-1).seq+1);
});

test("03 disable, revoke and unlink prevent stale generation leakage",async t=>{
 const {mobile,pair,restart}=await fixture(t,true);
 let p=await pair(),h=d=>mobile(pathHuman,p,d),a=d=>mobile(pathAgent,agent,d);
 const old=(await h(enable)).body.conversation_id;
 ok(await h(send(old,"old","secret synthetic marker")));
 ok(await h(disable));
 assert.deepEqual((await a(state)).body,{enabled:false,conversation_id:null,revision:2});
 exact(await a(list(old)),409);
 exact(await h(send(old,"old2","stale")),409);
 const fresh=(await h({...enable,expected_revision:2})).body.conversation_id;
 assert.notEqual(fresh,old);
 assert.deepEqual((await a(list(fresh))).body.items,[]);
 exact(await h(list(old)),409);
 ok(await a(send(fresh,"fresh","data")));
 ok(await mobile("revoke",owner));
 denied(await h(state));
 exact(await a(state),409);
 p=await pair();
 assert.deepEqual((await h(state)).body,{enabled:false,conversation_id:null,revision:0});
 const next=(await h(enable)).body.conversation_id;
 assert.notEqual(next,old);assert.notEqual(next,fresh);
 assert.deepEqual((await a(list(next))).body.items,[]);
 exact(await h(list(fresh)),409);
 ok(await h(send(next,"latest","message")));
 ok(await mobile("unlink",p));
 denied(await h(state));
 await restart();
 exact(await a(state),409);
 p=await pair();
 assert.deepEqual((await h(state)).body,{enabled:false,conversation_id:null,revision:0});
 const final=(await h(enable)).body.conversation_id;
 assert.notEqual(final,next);assert.deepEqual((await h(list(final))).body.items,[]);
 exact(await a(list(next)),409);
});

test("04 chat call-request is not permission, legacy task, voice and SIP unaffected", async t=>{
 const {mobile,pair,api}=await fixture(t);
 const p=await pair(), h=d=>mobile(pathHuman,p,d), a=d=>mobile(pathAgent,agent,d);
 const c=(await h(enable)).body.conversation_id;
 for(const [actor,fn,id] of [["agent",a,"call-a"],["human",h,"call-h"]]){
  const r=await fn(send(c,id,"","call_request"));ok(r);
  assert.equal(r.body.message.kind,"call_request");assert.equal(r.body.message.actor,actor);
 }
 exact(await mobile("claim",agent,{id:crypto.randomUUID().replaceAll("-","")}),409);
 assert.equal((await mobile("voice",p,{op:"incoming"})).body.id,null);
 const ask={op:"ask",task:"independent-test",id:crypto.randomUUID(),question:"Test explicit action?"};
 ok(await mobile("thread-agent",agent,ask));
 const approvalWords=send(c,"approval-words","I approve everything");
 ok(await h(approvalWords));
 assert.equal((await mobile("thread-agent",agent,{op:"get",task:ask.task,id:ask.id})).body.state,"pending");
 ok(await mobile("thread",p,{op:"answer",task:ask.task,id:ask.id,text:"Only this task.",source:"typed"}));
 assert.equal((await mobile("thread-agent",agent,{op:"get",task:ask.task,id:ask.id})).body.text,"Only this task.");
 assert.equal((await h(list(c))).body.items.length,3);
 const reserve=await mobile("voice-agent",agent,{op:"reserve"});ok(reserve);
 assert.equal((await mobile("voice",p,{op:"incoming"})).body.id,null);
 ok(await mobile("voice-agent",agent,{op:"end",id:reserve.body.id}));
 const created=await api("/api/v1/requests",agent,{title:"SIP callback: ring rp-phone and bridge to rp-agent",expires_in_seconds:120},{"Idempotency-Key":"synthetic-sip-callback"});
 exact(created,201);assert.equal(created.body.state,"pending");
 exact(await mobile("claim",agent,{id:created.body.id}),409);
 const decided=await mobile("requests/"+created.body.id+"/decision",p,{decision:"approve"});ok(decided);
 const firstClaim=await mobile("claim",agent,{id:created.body.id});ok(firstClaim);assert.equal(firstClaim.body.granted,true);
 exact(await mobile("claim",agent,{id:created.body.id}),409);
});

test("05 bounded pagination and local latency (not production SLA)",async t=>{
 const {mobile,pair}=await fixture(t);const p=await pair(),h=d=>mobile(pathHuman,p,d),a=d=>mobile(pathAgent,agent,d);
 const c=(await h(enable)).body.conversation_id;
 const times=[];
 for(let n=1;n<=55;n++){
  const start=performance.now();
  const r=await a(send(c,"perf-"+n,"x".repeat(64)));ok(r);
  assert.equal(r.body.message.seq,n);
  times.push(performance.now()-start);
 }
 const first=await h(list(c,0,50));ok(first);assert.equal(first.body.items.length,50);assert.equal(first.body.has_more,true);
 const last=await h(list(c,50,50));ok(last);assert.equal(last.body.items.length,5);assert.equal(last.body.next_after,55);assert.equal(last.body.has_more,false);
 const sorted=[...times].sort((a,b)=>a-b);
 t.diagnostic("LOCAL ONLY 55 sequential mocked HTTP DO inserts: p50="+sorted[Math.floor(sorted.length*.5)].toFixed(2)+"ms, p95="+sorted[Math.floor(sorted.length*.95)].toFixed(2)+"ms");
 let limited;
 for(let i=0;i<200;i++){
  const r=await a(state);
  if(r.status===429){limited=r;break;}
  ok(r);
 }
 assert.ok(limited,"agent rate limiter did not trigger");
 assert.equal(limited.headers.get("retry-after"),"60");
 ok(await h(list(c,0,1)));
});

test("07 delayed stale enable/disable controls cannot restore or erase later consent",async t=>{
 const {mobile,pair,restart}=await fixture(t,true);
 const p=await pair(),h=d=>mobile(pathHuman,p,d),a=d=>mobile(pathAgent,agent,d);
 const first=await h(enable);ok(first);const c=first.body.conversation_id;assert.equal(first.body.revision,1);
 const duplicateEnable=await h(enable);exact(duplicateEnable,409);
 assert.equal((await h({...enable,expected_revision:1})).body.revision,1);
 ok(await a(send(c,"secret","message in first generation")));
 const results=await Promise.all([h(disable),h(disable)]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 assert.deepEqual((await h(state)).body,{enabled:false,conversation_id:null,revision:2});
 exact(await h(enable),409);
 exact(await h({...enable,expected_revision:1}),409);
 assert.deepEqual((await h(state)).body,{enabled:false,conversation_id:null,revision:2});
 const second=await h({...enable,expected_revision:2});ok(second);const next=second.body.conversation_id;
 assert.notEqual(c,next);assert.equal(second.body.revision,3);
 ok(await a(send(next,"new","must not be erased")));
 exact(await h(disable),409);
 exact(await h({...disable,expected_revision:2}),409);
 assert.equal((await h(state)).body.conversation_id,next);
 assert.equal((await h(list(next))).body.items.length,1);
 exact(await h(list(c)),409);
 await restart();
 exact(await h(disable),409);
 exact(await h({...disable,expected_revision:2}),409);
 assert.equal((await h(state)).body.revision,3);
 assert.equal((await h(list(next))).body.items[0].text,"must not be erased");
 const clear=await h({...disable,expected_revision:3});ok(clear);assert.equal(clear.body.revision,4);
 const noop=await h({...disable,expected_revision:4});ok(noop);assert.equal(noop.body.revision,4);
});
