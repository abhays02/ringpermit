import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {Chat} from '../../.test-dist/chat-capacity.mjs';

test('06 production Chat class on local native SQLite reaches retention cap, exact retry survives, clear purges rows',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const storage={
  sql:{
   exec:(sql,...args)=>({toArray:()=>db.prepare(sql).all(...args)})
  },
  transactionSync(fn){db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(err){db.exec('ROLLBACK');throw err;}}
 };
 // Workerd executes writes on exec(), not on toArray(); execute once at call time.
 storage.sql.exec=(sql,...args)=>{
  const rows=db.prepare(sql).all(...args);
  return {toArray:()=>rows};
 };
 storage.sql.exec("CREATE TABLE mobile(k TEXT PRIMARY KEY,v TEXT)");
 const chat=new Chat(storage);
 const value=async(r)=>({status:r.status,data:await r.json()});
 const enabled=await value(chat.command(false,{op:'enable',expected_revision:0}));assert.equal(enabled.status,200);
 const c=enabled.data.conversation_id;
 const first={op:'send',conversation_id:c,client_event_id:"fixture-0",kind:"text",text:"sample"};
 const start=performance.now();
 for(let i=0;i<1000;i++){
  const r=await value(chat.command(true,{...first,client_event_id:"fixture-"+i}));
  assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.message.seq,i+1);assert.equal(r.data.duplicate,false);
 }
 t.diagnostic("LOCAL native SQLite direct 1000 inserts in "+(performance.now()-start).toFixed(1)+" ms; not a hosted service benchmark");
 const rejected=await value(chat.command(true,{...first,client_event_id:"fixture-overflow"}));
 assert.equal(rejected.status,409);assert.match(rejected.data.error,/capacity/);
 const duplicate=await value(chat.command(true,first));
 assert.equal(duplicate.status,200);assert.equal(duplicate.data.duplicate,true);assert.equal(duplicate.data.message.seq,1);
 const conflict=await value(chat.command(true,{...first,text:"different"}));assert.equal(conflict.status,409);
 const recreated=new Chat(storage);
 const page=await value(recreated.command(false,{op:'list',conversation_id:c,after:950,limit:50}));
 assert.equal(page.status,200);assert.equal(page.data.items.length,50);assert.equal(page.data.next_after,1000);assert.equal(page.data.has_more,false);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM chat_messages').get().n,1000);
 assert.equal((await value(recreated.command(false,{op:'disable',expected_revision:1}))).status,200);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM chat_messages').get().n,0);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM mobile WHERE k='chat'").get().n,0);
 const after=await value(recreated.command(false,{op:'list',conversation_id:c,after:0,limit:50}));assert.equal(after.status,409);
});
