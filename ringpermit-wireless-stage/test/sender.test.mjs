import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,verify,randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {build} from 'esbuild';

const {outputFiles}=await build({entryPoints:['src/sender.ts'],write:false,format:'esm'});
const {Sender}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const oauth='https://oauth2.googleapis.com/token';
const scope='https://www.googleapis.com/auth/firebase.messaging';
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const config={
  type:'service_account',project_id:'ringpermit-dev',token_uri:oauth,
  client_email:'ringpermit-fcm-sender@ringpermit-dev.iam.gserviceaccount.com',
  private_key_id:'a'.repeat(40),private_key:privateKey.export({format:'pem',type:'pkcs8'})
};
const env={FCM_SERVICE_ACCOUNT_JSON:JSON.stringify(config)};
const token=()=>Response.json({access_token:randomUUID(),token_type:'Bearer',expires_in:3600});
function checkJWT(body){
  const form=new URLSearchParams(body);
  assert.equal(form.get('grant_type'),'urn:ietf:params:oauth:grant-type:jwt-bearer');
  const [header,claims,sig]=form.get('assertion').split('.');
  assert(verify('RSA-SHA256',Buffer.from(header+'.'+claims),publicKey,Buffer.from(sig,'base64url')));
  const decode=value=>JSON.parse(Buffer.from(value,'base64url'));
  assert.deepEqual(decode(header),{alg:'RS256',typ:'JWT',kid:config.private_key_id});
  const data=decode(claims);
  assert(Math.abs(data.iat-Date.now()/1000)<10);
  assert.deepEqual(data,{iss:config.client_email,aud:oauth,scope,iat:data.iat,exp:data.iat+300});
}

test('coalesces concurrent renewals, refreshes early and backs off after rejection',async t=>{
  let now=Date.now(),requests=0,mode='success';
  t.mock.method(Date,'now',()=>now);
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    requests++;
    assert.equal(url,oauth);
    assert.equal(options.redirect,'manual');
    assert.equal(options.method,'POST');
    checkJWT(options.body);
    if(mode==='redirect')return Response.redirect('https://invalid.invalid/');
    if(mode==='malformed')return Response.json({token_type:'Bearer',access_token:'invalid',expires_in:0});
    return token();
  });
  const sender=new Sender(env);
  const tokens=await Promise.all(Array.from({length:10},()=>sender.token()));
  assert.equal(new Set(tokens).size,1);
  assert.equal(requests,1);
  now+=3539999;
  assert(await sender.token()===tokens[0]);
  now++;
  const fresh=await sender.token();
  assert(fresh!==tokens[0]);
  assert.equal(requests,2);
  sender.result(fresh,401);
  await assert.rejects(sender.token(),/unavailable/);
  assert.equal(requests,2);
  now+=30000;
  mode='redirect';
  await assert.rejects(sender.token(),/unavailable/);
  now+=59999;
  await assert.rejects(sender.token(),/unavailable/);
  assert.equal(requests,3);
  now++;
  mode='malformed';
  await assert.rejects(sender.token(),/unavailable/);
  now+=120000;
  mode='success';
  await sender.token();
  assert.equal(requests,5);
});

test('invalid or conflicting identity fails without an outbound request',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>token());
  for(const patch of [{project_id:'other'},{client_email:'admin@example.invalid'},
      {token_uri:'https://invalid.invalid'},{private_key:'bad'},{type:'other'}]){
    await assert.rejects(new Sender({FCM_SERVICE_ACCOUNT_JSON:JSON.stringify({...config,...patch})}).token());
  }
  for(const invalid of [{}, {...env,FCM_ACCESS_TOKEN:randomUUID()},{FCM_SERVICE_ACCOUNT_JSON:'{'}])
    await assert.rejects(new Sender(invalid).token());
  assert.equal(mock.mock.callCount(),0);
});

test('workerd signs locally, uses the exchanged token for FCM and suppresses revoked delivery',async()=>{
  const agent=randomUUID(),owner=randomUUID(),bearer=randomUUID();
  let exchanges=0,deliveries=0,release;
  const gate=new Promise(resolve=>{release=resolve});
  const cfg=convertV4MiniflareOptions({name:'sender-test',modules:true,
    scriptPath:'.test-dist/index.mjs',compatibilityDate:'2025-10-01',host:'127.0.0.1',
    durableObjects:{RELAY:{className:'RingPermitStore',useSQLite:true}},
    bindings:{...env,RINGPERMIT_AGENT_TOKEN:agent,RINGPERMIT_OWNER_TOKEN:owner},
    outboundService:async req=>{
      if(req.url===oauth){
        exchanges++;
        checkJWT(await req.text());
        await gate;
        return Response.json({access_token:bearer,token_type:'Bearer',expires_in:3600});
      }
      assert.equal(req.url,'https://fcm.googleapis.com/v1/projects/ringpermit-dev/messages:send');
      assert(req.headers.get('authorization')==='Bearer '+bearer);
      const message=(await req.json()).message;
      assert(message.token==='new'.repeat(32));
      assert.deepEqual(Object.keys(message.data),['request_id']);
      deliveries++;
      return Response.json({});
    }});
  cfg.telemetry={enabled:false};
  const mf=new Miniflare(cfg);
  async function post(path,key,data={}){
    const r=await mf.dispatchFetch('https://test.invalid'+path,{method:'POST',
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':randomUUID()},
      body:JSON.stringify(data)});
    assert(r.ok);
    return r.json();
  }
  async function register(name){
    const {code}=await post('/mobile/invite',owner);
    const {secret}=await post('/mobile/pair',code);
    await post('/mobile/push',secret,{fcm:name.repeat(32)});
  }
  async function until(predicate){
    for(let i=0;i<100&&!predicate();i++)await delay(50);
    assert(predicate());
  }
  try{
    await register('old');
    await post('/api/v1/requests',agent,{title:'fixture'});
    await until(()=>exchanges===1);
    await post('/mobile/revoke',owner);
    release();
    await register('new');
    for(let i=0;i<2;i++)await post('/api/v1/requests',agent,{title:'fixture'});
    await until(()=>deliveries===2);
    assert.equal(exchanges,1);
  }finally{release();await mf.dispose()}
});

test('federated fetch fixes the destination and never supplies its own bearer',async t=>{
  const network=t.mock.method(globalThis,'fetch',async()=>{throw Error('unexpected fallback')});
  let calls=0;
  const binding={async fetch(url,init){
    calls++;
    assert.equal(this,binding);
    assert.equal(url,'https://fcm.googleapis.com/v1/projects/ringpermit-dev/messages:send');
    assert.equal(init.redirect,'manual');
    assert.equal(init.method,'POST');
    assert(!init.headers.has('Authorization'));
    assert.deepEqual(JSON.parse(init.body).message.data,{request_id:'fixture'});
    return Response.json({});
  }};
  const sender=new Sender({FCM_GCP:binding,FCM_ACCESS_TOKEN:randomUUID()});
  await assert.rejects(sender.token());
  const send=await sender.prepare();
  assert((await send('fixture',{request_id:'fixture'},15)).ok);
  assert.equal(calls,1);
  assert.equal(network.mock.callCount(),0);
});

test('broken federation cannot downgrade to JWT or manual tokens',async t=>{
  const network=t.mock.method(globalThis,'fetch',async()=>Response.json({}));
  for(const legacy of [env,{FCM_ACCESS_TOKEN:randomUUID()}]){
    for(const invalid of [null,{},undefined])
      await assert.rejects(new Sender({...legacy,FCM_GCP:invalid}).prepare());
    for(const status of [0,401,403,429,503]){
      let calls=0;
      const sender=new Sender({...legacy,FCM_GCP:{fetch:async()=>{
        calls++;
        if(!status)throw Error('sensitive mock detail');
        return new Response(null,{status});
      }}});
      const deliver=await sender.prepare();
      if(status)assert.equal((await deliver('fixture',{},5)).status,status);
      else await assert.rejects(deliver('fixture',{},5),{message:'sender unavailable'});
      await assert.rejects(sender.prepare());
      assert.equal(calls,1);
    }
  }
  assert.equal(network.mock.callCount(),0);
});
