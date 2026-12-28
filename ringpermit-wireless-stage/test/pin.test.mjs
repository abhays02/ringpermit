import test from 'node:test';
import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
const host='https://ringpermit-private-stage.shuklaabhay075.workers.dev';
const owner=crypto.randomUUID(), agent=crypto.randomUUID();
const auth={id:'fixture',pin:crypto.randomUUID()}, config={...auth,expires:Math.floor(Date.now()/1000)+600};
const headers={Origin:host,'X-RingPermit-Action':'invite','Content-Type':'application/json'};
function start(t,c,dir){
 const cfg=convertV4MiniflareOptions({name:'pin-test',host:'127.0.0.1',modules:true,scriptPath:'.test-dist/index.mjs',compatibilityDate:'2025-10-01',durableObjects:{RELAY:{className:'RingPermitStore',useSQLite:true}},bindings:{RINGPERMIT_OWNER_TOKEN:owner,RINGPERMIT_AGENT_TOKEN:agent,...c?{PAIRING_ACCESS:JSON.stringify(c)}:{}}});
 cfg.telemetry={enabled:false};if(dir)cfg.resourcePersistencePath=dir;
 const mf=new Miniflare(cfg);if(t)t.after(()=>mf.dispose());
 const post=(data=auth,h=headers)=>mf.dispatchFetch(host+'/owner/invite',{method:'POST',headers:h,body:JSON.stringify(data)});
 return {mf,post};
}
test('owner page, origin, CSRF, one use, revoke',async t=>{
 const {mf,post}=start(t,config);
 const page=await mf.dispatchFetch(host+'/owner');
 assert.equal(page.status,200);
 assert.equal(page.headers.get('cache-control'),'no-store');
 assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
 const html=await page.text();
 for(const s of [owner,agent,auth.pin])assert.ok(!html.includes(s));
 for(const h of [{Origin:'https://other.invalid'},{'X-RingPermit-Action':''},{Cookie:'x=y'}])assert.equal((await post(auth,{...headers,...h})).status,403);
 assert.equal((await post({...auth,id:'wrong'})).status,403);
 const results=await Promise.all([post(),post()]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 const {code,expires_in}=await results.find(r=>r.ok).json();
 assert.equal(expires_in,300);
 const mobile=(p,k)=>mf.dispatchFetch(host+'/mobile/'+p,{method:'POST',headers:{Authorization:'Bearer '+k}});
 assert.equal((await mobile('pair',code)).status,200);
 assert.equal((await mobile('pair',code)).status,401);
 assert.equal((await mobile('revoke',owner)).status,200);
 assert.equal((await post()).status,409);
});
test('lock persists across restart',async t=>{
 const dir=mkdtempSync(tmpdir()+'/rp-pin-');t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const a=start(null,config,dir);
 try{for(let i=0;i<5;i++)assert.equal((await a.post({...auth,pin:'wrong'})).status,403)}finally{await a.mf.dispose()}
 assert.equal((await start(t,config,dir).post()).status,429);
});
test('disabled, weak and expired access',async t=>{
 for(const c of [null,{...config,pin:'1234'},{...config,pin:'12345678901234567890'},{...config,expires:1}]){
  const {post}=start(t,c);assert.equal((await post(c?{id:c.id,pin:c.pin}:auth)).status,403);
 }
});
