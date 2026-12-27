import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import assert from "node:assert/strict";
const owner=crypto.randomUUID(),agent=crypto.randomUUID();
let sent=[];
const cfg=convertV4MiniflareOptions({name:'private-test',modules:true,scriptPath:'.test-dist/index.mjs',compatibilityDate:'2025-10-01',host:'127.0.0.1',durableObjects:{RELAY:{className:'RingPermitStore',useSQLite:true}},bindings:{RINGPERMIT_AGENT_TOKEN:agent,RINGPERMIT_OWNER_TOKEN:owner,FCM_ACCESS_TOKEN:"test-only"},
outboundService:async req=>{
 assert.equal(req.url,"https://fcm.googleapis.com/v1/projects/ringpermit-dev/messages:send");
 assert.equal(req.headers.get("authorization"),"Bearer test-only");
 sent.push((await req.json()).message);
 return new Response("{}");
}});
cfg.telemetry={enabled:false};
const mf=new Miniflare(cfg);
async function post(path,t,payload){
 const res=await mf.dispatchFetch("https://test.invalid"+path,{method:"POST",headers:{Authorization:"Bearer "+t,"Content-Type":"application/json","Idempotency-Key":"key"},body:JSON.stringify(payload)});
 assert.ok(res.ok,res.status+" "+path);return await res.json()
}
try{
 const code=(await post("/mobile/invite",owner,{})).code;
 const secret=(await post("/mobile/pair",code,{})).secret;
 for(const [route,credential] of [["pair",code],["push",agent],["push",owner]]){
   const denied=await mf.dispatchFetch("https://test.invalid/mobile/"+route,{method:"POST",headers:{Authorization:"Bearer "+credential,"Content-Type":"application/json"},body:JSON.stringify({fcm:"fixture".repeat(15)})});
   assert.equal(denied.status,401);
 }
 await post("/mobile/push",secret,{fcm:"fixture".repeat(15)});
 const create=()=>post("/api/v1/requests",agent,{title:"private"});
 const item=await create();await create();
 await new Promise(r=>setTimeout(r,500));
 assert.equal(sent.length,1);
 assert.equal(sent[0].token,"fixture".repeat(15));
 assert.deepEqual(sent[0].data,{request_id:item.id});
 assert.equal(sent[0].android.priority,"HIGH");
 assert.ok(parseInt(sent[0].android.ttl)<=120);
 console.log("PASS intercepted FCM v1 request, no external delivery, idempotent send");
}finally{await mf.dispose()}
