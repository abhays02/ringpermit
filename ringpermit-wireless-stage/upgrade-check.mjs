// Run after npm test in a checkout containing the exact stage base commit.
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import assert from 'node:assert/strict';

const base=process.argv.includes('--active')?'71171bc64ff1b392be715ca7241a4fb0d815f979':'b813da92100c82c6f5451b9b7c9e41c9247b0a6c';
const root='ringpermit-wireless-stage/';
const git=(...args)=>execFileSync('git',args);
git('merge-base','--is-ancestor',base,'HEAD');
git('diff','--exit-code',base,'--','wrangler.jsonc','src/mcp.ts');
git('diff','--exit-code','e3ec77ff53cef3e954c33bbc2583b9125ac235d7','--','Relay.java');
// Reviewed plugin and human-owner changes. Preserve exact file checks in addition to exercising both stores.
for(const [path,blob] of Object.entries({
  'package.json':'055f7d76ed4fa97d2a5c65a55fb05df04d61d136',
  'package-lock.json':'4c4d6634bd43e9e224fe41688ba628bccf2b2c7a',
  'src/index.ts':'6eb6145f4f80c194b24a2d703aad20ee6699df50',
  'src/store.ts':'cc17f8f41d39b96b1bd021b5dbbbe7cffc3ccc83',
  'src/http.ts':'c160e9d6b55ef4ef093be2a19b9dd3ced49dd3ab',
  'src/mobile.ts':'028265e81d0eae7bb9aceb2aa9f0f6bdb4830eb8',
  'src/human.ts':'bb6cb578697199b2d42cc9abb559fef8c0602ddc',
  'src/pin.ts':'7e17d6e7c2baa182bc17bf8aa9e1a91cb86a5ac8',
  'src/thread.ts':'ecdc739bc5f2119b3c7e5cfc23168aa692101fbb',
  'src/plugin.ts':'7210d5c1159f13deb11ff9a3aaf967f792e1d5f0',
}))assert.equal(git('hash-object',path).toString().trim(),blob,path);
const dir=mkdtempSync('.test-dist/upgrade-');
const agent=randomUUID(),owner=randomUUID();
let mf;
async function boot(scriptPath){
  if(mf)await mf.dispose();
  const cfg=convertV4MiniflareOptions({name:'ringpermit-private-stage',modules:true,scriptPath,
    host:'127.0.0.1',compatibilityDate:'2025-10-01',
    durableObjects:{RELAY:{className:'RingPermitStore',useSQLite:true}},
    bindings:{RINGPERMIT_AGENT_TOKEN:agent,RINGPERMIT_OWNER_TOKEN:owner},
    outboundService:()=>{throw Error('network disabled')}});
  cfg.resourcePersistencePath=dir+'/storage';
  cfg.telemetry={enabled:false};
  mf=new Miniflare(cfg);
  await mf.ready;
}
async function call(path,token,body,status=200,key='upgrade'){
  const res=await mf.dispatchFetch('https://local.invalid'+path,{
    method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,
      'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(body)});
  assert.equal(res.status,status,path);
  return res.json();
}
try{
  for(const file of ['index','store','mobile','mcp','http',...(process.argv.includes('--active')?['human','sender','voice','plugin','pin']:[])])
    writeFileSync(dir+'/'+file+'.ts',git('show',base+':'+root+'src/'+file+'.ts'));
  const old=dir+'/old.mjs';
  await build({entryPoints:[dir+'/index.ts'],outfile:old,format:'esm',bundle:true,
    target:'es2022',external:['cloudflare:workers']});
  await boot(old);
  const {code}=await call('/mobile/invite',owner,{});
  const {secret}=await call('/mobile/pair',code,{});
  await call('/mobile/push',secret,{fcm:'synthetic'.repeat(10)});
  const api='/api/v1/requests', mobile='/mobile/requests';
  const create=key=>call(api,agent,{title:'Synthetic '+key,expires_in_seconds:120},201,key);
  const first=await create('before');
  await boot('.test-dist/index.mjs');
  await call('/plugin/mcp',agent,{},404);
  await call('/mobile/plugin-consent',owner,{enabled:true},401);
  assert.equal((await call('/mobile/status',owner)).registered,true);
  await call('/mobile/pair',code,{},401);
  assert.equal((await create('before')).id,first.id);
  assert.equal((await call(mobile,secret))[0].id,first.id);
  const decision=mobile+'/'+first.id+'/decision';
  await call(decision,agent,{decision:'approve'},401);
  await call(decision,secret,{decision:'reject'});
  await call(decision,secret,{decision:'approve'},409);
  await call('/mobile/voice-agent',agent,{op:'reserve'});
  const second=await create('after');
  await boot(old);
  assert.equal((await call(api+'/'+first.id,agent)).state,'rejected');
  assert.equal((await call(mobile,secret))[0].id,second.id);
  await call(mobile+'/'+second.id+'/decision',secret,{decision:'approve'});
  await boot('.test-dist/index.mjs');
  assert.equal((await call(api+'/'+second.id,agent)).state,'approved');
  await call('/mobile/revoke',owner,{});
  await call(mobile,secret,undefined,401);
  console.log('PASS stage -> candidate -> stage -> candidate, pairing and SQLite receipts preserved');
}finally{
  if(mf)await mf.dispose();
  rmSync(dir,{recursive:true,force:true});
}
