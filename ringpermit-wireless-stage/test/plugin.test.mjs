import test from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import express from "express";
import pkce from "pkce-challenge";
import {generateKeyPair,exportJWK,SignJWT} from "jose";
import {authorizationHandler} from "@modelcontextprotocol/sdk/server/auth/handlers/authorize.js";
import {tokenHandler} from "@modelcontextprotocol/sdk/server/auth/handlers/token.js";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StreamableHTTPClientTransport} from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";

const origin="https://relay.invalid",issuer="https://issuer.invalid",subject="synthetic-user";
const client="fixture-app",scope="ringpermit.notify",resource=origin+"/plugin/mcp";
const {privateKey,publicKey}=await generateKeyPair("ES256");
const config={origin,issuer,subject,client,publicKey:await exportJWK(publicKey)};
const now=()=>Math.floor(Date.now()/1000);
const issue=(claims={})=>new SignJWT({iss:issuer,sub:subject,client_id:client,aud:resource,
 iat:now(),exp:now()+180,scope,...claims}).setProtectedHeader({alg:"ES256",typ:"at+jwt"}).sign(privateKey);

// Loopback-only synthetic IdP. The MCP SDK validates S256 and the registered client.
async function authorize(t){
 const redirect_uri="https://client.invalid/return";
 const app=express();
 let pending;
 const provider={
  clientsStore:{getClient:id=>id===client?{client_id:id,redirect_uris:[redirect_uri],token_endpoint_auth_method:"none"}:undefined},
  authorize:async(_,p,res)=>{
   assert.equal(p.resource.href,resource);assert.deepEqual(p.scopes,[scope]);
   pending={code:crypto.randomUUID(),challenge:p.codeChallenge};
   res.redirect(redirect_uri+"?"+new URLSearchParams({code:pending.code,state:p.state}));
  },
  challengeForAuthorizationCode:async(_,code)=>pending?.code===code?pending.challenge:"invalid",
  exchangeAuthorizationCode:async(_,code,_v,redirect,aud)=>{
   assert.equal(code,pending.code);assert.equal(redirect,redirect_uri);assert.equal(aud.href,resource);
   pending=undefined;
   return {access_token:await issue(),token_type:"Bearer",expires_in:180};
  }
 };
 app.use("/authorize",authorizationHandler({provider}));
 app.use("/token",tokenHandler({provider}));
 const listener=app.listen(0,"127.0.0.1");
 t.after(()=>listener.close());
 await once(listener,"listening");
 const base="http://127.0.0.1:"+listener.address().port;
 const {code_challenge,code_verifier}=await pkce(),state=crypto.randomUUID();
 const common={client_id:client,redirect_uri,resource};
 const r=await fetch(base+"/authorize?"+new URLSearchParams({...common,code_challenge,code_challenge_method:"S256",scope,state,response_type:"code"}),{redirect:"manual"});
 const params=new URL(r.headers.get("location")).searchParams;
 assert.equal(params.get("state"),state);assert.ok(params.has("code"));
 const exchange=v=>fetch(base+"/token",{method:"POST",body:new URLSearchParams({...common,grant_type:"authorization_code",code:params.get("code"),code_verifier:v})});
 assert.equal((await exchange("x".repeat(48))).status,400);
 const result=await exchange(code_verifier);
 assert.equal(result.status,200);
 assert.equal((await exchange(code_verifier)).status,400);
 return (await result.json()).access_token;
}

for(const mode of ["accepted","rejected","missing"])test("plugin OAuth and device "+mode,async t=>{
 const owner=crypto.randomUUID(),agent=crypto.randomUUID(),fcm="synthetic".repeat(10);
 const messages=[];
 const options=convertV4MiniflareOptions({name:"plugin-test",modules:true,host:"127.0.0.1",
  scriptPath:".test-dist/index.mjs",compatibilityDate:"2025-10-01",
  durableObjects:{RELAY:{className:"RingPermitStore",useSQLite:true}},
  bindings:{RINGPERMIT_AGENT_TOKEN:agent,RINGPERMIT_OWNER_TOKEN:owner,PLUGIN_OAUTH:JSON.stringify(config),
   ...mode==="missing"?{}:{FCM_ACCESS_TOKEN:"test-only"}},
  outboundService:async req=>{
   assert.equal(req.url,"https://fcm.googleapis.com/v1/projects/ringpermit-dev/messages:send");
   messages.push((await req.json()).message);
   return new Response("{}",{status:mode==="accepted"?200:403});
  }
 });
 options.telemetry={enabled:false};
 const mf=new Miniflare(options);
 t.after(()=>mf.dispose());
 const post=(path,bearer,body={})=>mf.dispatchFetch(origin+path,{method:"POST",headers:{
  Authorization:"Bearer "+bearer,"Content-Type":"application/json"},body:JSON.stringify(body)});
 const challenge=await post("/plugin/mcp",agent);
 assert.equal(challenge.status,401);
 const meta=challenge.headers.get("www-authenticate").match(/resource_metadata="([^"]+)"/)[1];
 assert.equal((await (await mf.dispatchFetch(meta)).json()).resource,resource);
 for(const token of [owner,await issue({sub:"other"}),await issue({aud:origin}),await issue({client_id:"other"}),
  await issue({iss:origin}),await issue({exp:now()-1}),await issue({exp:now()+3600})])
  assert.equal((await post("/plugin/mcp",token)).status,401);
 assert.equal((await post("/plugin/mcp",await issue({scope:"admin"}))).status,403);
 const invite=await (await post("/mobile/invite",owner)).json();
 const {secret}=await (await post("/mobile/pair",invite.code)).json();
 assert.ok((await post("/mobile/push",secret,{fcm})).ok);
 const consent=(enabled,bearer=owner)=>post("/mobile/plugin-consent",bearer,{enabled});
 assert.equal((await consent(true,agent)).status,403);
 assert.ok((await consent(true)).ok);
 await new Promise(r=>setTimeout(r,1050));
 const token=await authorize(t);
 assert.equal((await post("/mcp",token)).status,401);
 const sdk=new Client({name:"test",version:"1"});
 t.after(()=>sdk.close());
 await sdk.connect(new StreamableHTTPClientTransport(new URL(resource),{
  requestInit:{headers:{authorization:"Bearer "+token}},fetch:(u,i)=>mf.dispatchFetch(u,i)}));
 const {tools}=await sdk.listTools();
 assert.deepEqual(tools.map(x=>x.name),["notify_completion"]);
 assert.equal(tools[0].annotations.readOnlyHint,false);
 for(const value of [secret,fcm,agent,owner,subject,token])assert.ok(!JSON.stringify(tools).includes(value));
 const key=crypto.randomUUID();
 const notify=async(args={})=>(await sdk.callTool({name:"notify_completion",arguments:{idempotency_key:key,...args}})).content[0].text;
 await notify({recipient:"arbitrary"});
 assert.equal(messages.length,0);
 const results=await Promise.all([notify(),notify()]);
 if(mode==="missing"){assert.deepEqual(results,["sender_missing","sender_missing"]);assert.equal(messages.length,0);return;}
 assert.deepEqual(results.sort(),["duplicate_no_send","provider_"+mode]);
 assert.equal(await notify({idempotency_key:crypto.randomUUID()}),"rate_limited");
 assert.equal(messages.length,1);
 assert.equal(messages[0].token,fcm);
 assert.deepEqual(Object.keys(messages[0].data),["request_id"]);
 assert.ok(parseInt(messages[0].android.ttl)<=120);
 assert.ok((await consent(false)).ok);
 assert.equal(await notify(),"consent_required");
 assert.ok((await post("/mobile/unlink",secret)).ok);
 assert.equal(await notify(),"consent_required");
 assert.equal(messages.length,1);
});
