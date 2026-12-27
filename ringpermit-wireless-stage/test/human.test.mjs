import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {SignJWT,generateKeyPair,exportPKCS8} from "jose";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";

const host="https://ringpermit-private-stage.shuklaabhay075.workers.dev",origin="https://owner.invalid";
const project="ringpermit-dev",email="fixture@example.invalid",uid="synthetic-user";
const owner=crypto.randomUUID(),agent=crypto.randomUUID();
const {privateKey}=await generateKeyPair("RS256",{extractable:true});
const certificate=execFileSync("sh",["-c","cat | openssl req -new -x509 -key /dev/stdin -subj /CN=synthetic"],{
 input:await exportPKCS8(privateKey),encoding:"utf8"});
const now=Math.floor(Date.now()/1000)-60;
function sign(changes={},kid="fixture"){
 return new SignJWT({iss:"https://securetoken.google.com/"+project,sub:uid,aud:project,email,email_verified:true,
  iat:now,exp:now+3600,auth_time:now,firebase:{sign_in_provider:"google.com"},...changes})
  .setProtectedHeader({alg:"RS256",kid}).sign(privateKey);
}
function setup(t,enabled=true,redirect=false){
 const config=convertV4MiniflareOptions({name:"owner-test",host:"127.0.0.1",modules:true,scriptPath:".test-dist/index.mjs",
  compatibilityDate:"2025-10-01",durableObjects:{RELAY:{className:"RingPermitStore",useSQLite:true}},
  bindings:{RINGPERMIT_OWNER_TOKEN:owner,RINGPERMIT_AGENT_TOKEN:agent,
   ...enabled?{HUMAN_OWNER:JSON.stringify({uid,email,origin}),PLUGIN_OAUTH:"fixture"}:{}},
  outboundService:async req=>{
   assert.equal(req.url,"https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com");
   assert.equal(req.headers.has("Authorization"),false);
   if(redirect)return Response.redirect("https://other.invalid/");
   return Response.json({fixture:certificate},{headers:{"Cache-Control":"public, max-age=600"}});
  }});
 config.telemetry={enabled:false};
 const mf=new Miniflare(config);
 t.after(()=>mf.dispose());
 const send=(path,token,body,headers={},target=host)=>mf.dispatchFetch(target+path,{method:"POST",headers:{
  Authorization:"Bearer "+token,"Content-Type":"application/json",...headers},body:JSON.stringify(body)});
 const act=(token,action="invite",headers={},confirmed=true,target=host)=>send("/human/device",token,{action,confirmed},
  {Origin:origin,"X-RingPermit-Confirm":"device",...headers},target);
 return {mf,act,send};
}
test("human access disabled by default",async t=>{
 const {act}=setup(t,false);
 assert.equal((await act(await sign())).status,404);
});
test("strict project, identity, recent Google sign-in, origin and confirmation",async t=>{
 const {mf,act,send}=setup(t);
 const pre=await mf.dispatchFetch(host+"/human/device",{method:"OPTIONS",headers:{Origin:origin}});
 assert.equal(pre.status,204);
 assert.equal(pre.headers.get("Access-Control-Allow-Origin"),origin);
 const token=await sign();
 for(const changes of [{iss:"other"},{aud:"other"},{aud:[project]},{sub:"other"},{email_verified:false},
  {email:"other@example.invalid"},{firebase:{sign_in_provider:"password"}},{firebase:{sign_in_provider:"google.com",tenant:"test"}},
  {exp:now-1},{auth_time:now-125},{auth_time:now+1},{iat:now+300}]){
  assert.equal((await act(await sign(changes))).status,403);
 }
 for(const other of [agent,owner,await sign({},"other"),token.slice(0,-8)+"abcdefgh"])
  assert.equal((await act(other)).status,403);
 for(const headers of [{Origin:"https://other.invalid"},{Origin:"null"},{Cookie:"test=1"},{"X-RingPermit-Confirm":""}]){
  const denied=await act(token,"invite",headers);
  assert.equal(denied.status,403);
 }
 assert.equal((await act(token,"invite",{},true,"https://other.invalid")).status,403);
 assert.equal((await act(token,"invite",{},false)).status,400);
 assert.equal((await act(token,"decision")).status,400);
 assert.equal((await send("/mcp",token,{})).status,401);
 assert.equal((await send("/mobile/voice-agent",token,{})).status,401);
});
test("one action per sign-in, v0.4 pairing, consent, revoke and replay",async t=>{
 const {act,send}=setup(t);
 const fresh=i=>sign({auth_time:now+i,iat:now+i});
 const token=await fresh(0);
 const attempts=await Promise.all([act(token),act(token)]);
 assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409]);
 const res=attempts.find(r=>r.ok);
 assert.equal(res.headers.get("cache-control"),"no-store");
 const invite=await res.json();
 assert.deepEqual(Object.keys(invite).sort(),["code","expires_in"]);
 assert.equal(invite.expires_in,300);
 assert.match(invite.code,/^[a-f0-9]{64}$/);
 const {secret}=await (await send("/mobile/pair",invite.code,{})).json();
 assert.equal((await send("/mobile/pair",invite.code,{})).status,401);
 assert.equal((await act(token)).status,409);
 assert.equal((await act(await fresh(1))).status,409);
 assert.ok((await send("/mobile/push",secret,{fcm:"synthetic".repeat(10)})).ok);
 for(const [i,action] of [[2,"enable"],[3,"disable"],[4,"revoke"]]){
  const r=await act(await fresh(i),action);
  assert.deepEqual(await r.json(),action==="revoke"?{revoked:true}:{enabled:action==="enable"});
 }
 assert.equal((await send("/mobile/push",secret,{fcm:"synthetic".repeat(10)})).status,401);
 assert.equal((await act(await fresh(4))).status,409);
});
test("limit authenticated attempts",async t=>{
 const {act}=setup(t);
 let limited=false;
 for(let i=0;i<11;i++){
  const r=await act(await sign({iat:now+i,auth_time:now+i}),"revoke");
  if(r.status===429){limited=true;break}
  assert.equal(r.status,200);
 }
 assert.ok(limited);
});

test("Google key redirects fail closed",async t=>{
 const {act}=setup(t,true,true);
 assert.equal((await act(await sign())).status,403);
});
