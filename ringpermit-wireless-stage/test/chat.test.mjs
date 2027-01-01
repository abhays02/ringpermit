import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
const agent='test-only-agent-token-aaaaaaaaaaaaaaaa';
const owner='test-only-owner-token-bbbbbbbbbbbbbbbb';
async function call(mf,role,path,body){
 const r=await mf.dispatchFetch('https://ringpermit.test/mobile/'+path,{
  method:'POST',headers:{authorization:'Bearer '+role,'content-type':'application/json'},
  body:JSON.stringify(body)});
 return [r.status,await r.json()];
}
test('paired handset explicitly opts into persistent chat, with bounded replay and no automatic call',async t=>{
 const config=convertV4MiniflareOptions({name:'chat-test',modules:true,scriptPath:'.test-dist/index.mjs',
  compatibilityDate:'2025-10-01',durableObjects:{RELAY:{className:'RingPermitStore',useSQLite:true}},
  bindings:{RINGPERMIT_AGENT_TOKEN:agent,RINGPERMIT_OWNER_TOKEN:owner}});
 config.telemetry={enabled:false};
 const mf=new Miniflare(config);
 t.after(()=>mf.dispose());
 const [,invite]=await call(mf,owner,'invite',{});
 const [,paired]=await call(mf,invite.code,'pair',{});
 const human=paired.secret;
 assert.ok(human);
 assert.deepEqual(await call(mf,human,'chat',{op:'status'}),[200,{enabled:false,conversation_id:null,revision:0}]);
 assert.equal((await call(mf,agent,'chat-agent',{op:'enable',expected_revision:0}))[0],403);
 const [code,enabled]=await call(mf,human,'chat',{op:'enable',expected_revision:0});
 assert.equal(code,200);
 const conversation_id=enabled.conversation_id;
 assert.ok(conversation_id);
 assert.deepEqual(await call(mf,agent,'chat-agent',{op:'status'}),[200,enabled]);
 assert.equal(enabled.revision,1);
 assert.equal((await call(mf,human,'chat',{op:'enable',expected_revision:0}))[0],409);
 assert.deepEqual(await call(mf,human,'chat',{op:'enable',expected_revision:1}),[200,enabled]);
 const msg={op:'send',conversation_id,client_event_id:'event-1',kind:'text',text:'Hello <script>'};
 const [sent,result]=await call(mf,human,'chat',msg);
 assert.equal(sent,200);
 assert.equal(result.message.actor,'human');
 assert.equal(result.message.seq,1);
 assert.equal(result.duplicate,false);
 const [again,replay]=await call(mf,human,'chat',msg);
 assert.equal(again,200);assert.equal(replay.duplicate,true);assert.deepEqual(replay.message,result.message);
 assert.equal((await call(mf,human,'chat',{...msg,text:'changed'}))[0],409);
 assert.equal((await call(mf,agent,'chat-agent',{...msg,text:'Reply'}))[0],200);
 assert.equal((await call(mf,agent,'chat-agent',{...msg,client_event_id:'event-2',kind:'call_request',text:'555'}))[0],400);
 assert.equal((await call(mf,agent,'chat-agent',{...msg,client_event_id:'event-2',kind:'call_request',text:''}))[0],200);
 const query={op:'list',conversation_id,after:0,limit:2};
 const [l,p]=await call(mf,human,'chat',query);
 assert.equal(l,200);assert.deepEqual(p.items.map(x=>x.actor),['human','agent']);
 assert.equal(p.next_after,2);assert.equal(p.has_more,true);
 const [,next]=await call(mf,agent,'chat-agent',{...query,after:p.next_after});
 assert.equal(next.items[0].kind,'call_request');assert.equal(next.has_more,false);
 const [,voice]=await call(mf,human,'voice',{op:'incoming'});
 assert.equal(voice.id,null);
 assert.equal((await call(mf,human,'chat',{op:'disable',expected_revision:1}))[0],200);
 assert.equal((await call(mf,agent,'chat-agent',query))[0],409);
 assert.equal((await call(mf,human,'chat',{op:'enable',expected_revision:0}))[0],409);
 const [,newChat]=await call(mf,human,'chat',{op:'enable',expected_revision:2});
 assert.equal(newChat.revision,3);
 assert.equal((await call(mf,human,'chat',{op:'disable',expected_revision:1}))[0],409);
 assert.deepEqual(await call(mf,human,'chat',{op:'status'}),[200,newChat]);
 assert.notEqual(newChat.conversation_id,conversation_id);
 assert.equal((await call(mf,human,'chat',query))[0],409);
 assert.equal((await call(mf,human,'unlink',{}))[0],200);
 assert.equal((await call(mf,human,'chat',{op:'status'}))[0],401);
});
