import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import assert from "node:assert/strict";
const owner=crypto.randomUUID(),agent=crypto.randomUUID();
let sent=[],rejectSender=false;
const cfg=convertV4MiniflareOptions({name:'private-test',modules:true,scriptPath:'.test-dist/index.mjs',compatibilityDate:'2025-10-01',host:'127.0.0.1',durableObjects:{RELAY:{className:'RingPermitStore',useSQLite:true}},bindings:{RINGPERMIT_AGENT_TOKEN:agent,RINGPERMIT_OWNER_TOKEN:owner,FCM_ACCESS_TOKEN:"test-only"},
outboundService:async req=>{
 assert.equal(req.url,"https://fcm.googleapis.com/v1/projects/ringpermit-dev/messages:send");
 assert.equal(req.headers.get("authorization"),"Bearer test-only");
 sent.push((await req.json()).message);
 return new Response("{}",{status:rejectSender?401:200});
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
 const voice=body=>post('/mobile/voice-agent',agent,body);
 const sdp='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=fingerprint:sha-256 fixture\r\na=sendrecv\r\na=candidate:fixture\r\n';
 const reserve=async()=>({op:'offer',id:(await voice({op:'reserve'})).id,sdp});
 const first=await reserve();
 assert.equal((await voice(first)).alert,'device_unregistered');
 await voice({op:'end',id:first.id});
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
 const offer=await reserve();
 const before=Date.now();
 await Promise.all([voice(offer),voice(offer),voice(offer)]);
 const live=await post('/mobile/voice',secret,{op:'incoming'});
 assert.equal(live.id,offer.id);
 await new Promise(r=>setTimeout(r,500));
 assert.equal(sent.length,2);
 const alert=sent[1];
 assert.deepEqual(alert.data,{voice_id:offer.id,expires_ms:String(live.expires)});
 assert.equal(alert.token,"fixture".repeat(15));
 assert.equal(alert.android.priority,'HIGH');
 assert.ok(parseInt(alert.android.ttl)>0 && parseInt(alert.android.ttl)<=45);
 assert.ok(live.expires<=before+45000);
 assert.equal((await voice(offer)).alert,'provider_accepted');
 await voice({op:'end',id:offer.id});
 assert.equal((await post('/mobile/voice',secret,{op:'incoming'})).id,null);
 const second=await reserve();
 assert.equal((await voice(second)).alert,'rate_limited');
 await post('/mobile/revoke',owner,{});
 await new Promise(r=>setTimeout(r,250));
 assert.equal(sent.length,2);
 console.log('PASS intercepted one voice send, concurrent duplicates, TTL, payload, cooldown, cancel and revoke');
 rejectSender=true;
 const again=await post("/mobile/invite",owner,{});
 const paired=await post("/mobile/pair",again.code,{});
 await post("/mobile/push",paired.secret,{fcm:"second".repeat(15)});
 const rejected=await reserve();
 await voice(rejected);
 await new Promise(r=>setTimeout(r,500));
 assert.equal((await voice(rejected)).alert,'provider_rejected');
 assert.equal(sent.length,3);
 assert.equal(sent[2].token,"second".repeat(15));
 console.log("PASS synthetic provider rejection reported without resend after re-pair");
}finally{await mf.dispose()}
