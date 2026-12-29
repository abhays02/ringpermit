import test from 'node:test';
import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
test("paired task threads, exact final answer, replay, decline and revoke",async t=>{
 const owner=crypto.randomUUID(),agent=crypto.randomUUID();
 const cfg=convertV4MiniflareOptions({name:"threads",modules:true,scriptPath:".test-dist/index.mjs",host:"127.0.0.1",compatibilityDate:"2025-10-01",durableObjects:{RELAY:{className:"RingPermitStore",useSQLite:true}},bindings:{RINGPERMIT_AGENT_TOKEN:agent,RINGPERMIT_OWNER_TOKEN:owner}});
 cfg.telemetry={enabled:false};
 const mf=new Miniflare(cfg);t.after(()=>mf.dispose());
 async function call(path,k,data={},status=200){
  const r=await mf.dispatchFetch("https://test.invalid/mobile/"+path,{method:"POST",headers:{Authorization:"Bearer "+k,"Content-Type":"application/json"},body:JSON.stringify(data)});
  assert.equal(r.status,status,path);return r.json();
 }
 const pair=async()=> (await call("pair",(await call("invite",owner)).code)).secret;
 const phone=await pair(),ask={op:"ask",task:"build-1",id:crypto.randomUUID(),question:"क्या हम शुरू करें?  Now?"};
 const a=(d,s)=>call("thread-agent",agent,d,s),p=(d,s)=>call("thread",phone,d,s);
 await call("thread-agent",owner,ask,403);await p(ask,403);
 await a(ask);await a(ask);await a({...ask,question:"changed"},409);
 const items=(await p({op:"list"})).items;
 assert.equal(items.length,1);assert.equal(items[0].question,ask.question);
 const answer={op:"answer",task:ask.task,id:ask.id,text:"हाँ,  अभी।",source:"speech"};
 await a(answer,403);await p({...answer,task:"other"},404);
 await Promise.all([p(answer),p(answer)]);await p({...answer,text:"changed"},409);
 const get={op:"get",task:ask.task,id:ask.id};
 assert.equal((await a(get)).text,answer.text);
 const next={...ask,id:crypto.randomUUID()};await a(next);
 await p({...get,id:next.id,op:"decline"});await p({...answer,id:next.id},409);
 const third={...ask,id:crypto.randomUUID()};await a(third);
 await a({...get,id:third.id,op:"cancel"});await p({...answer,id:third.id},409);
 await call("revoke",owner);await p({op:"list"},401);
 const fresh=await pair();assert.deepEqual((await call("thread",fresh,{op:"list"})).items,[]);
});
