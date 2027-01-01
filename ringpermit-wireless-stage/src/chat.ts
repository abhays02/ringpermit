import {z} from "zod";
import {fault,response} from "./http";

const CAPACITY=1000;
const utf8=new TextEncoder();
const conversation_id=z.string().regex(/^[a-f0-9-]{36}$/);
const command=z.discriminatedUnion("op",[
 z.strictObject({op:z.literal("status")}),
 z.strictObject({op:z.literal("enable"),expected_revision:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER-1)}),
 z.strictObject({op:z.literal("disable"),expected_revision:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER-1)}),
 z.strictObject({op:z.literal("list"),conversation_id,after:z.number().int().min(0).max(CAPACITY),limit:z.number().int().min(1).max(50)}),
 z.strictObject({op:z.literal("send"),conversation_id,client_event_id:z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  kind:z.enum(["text","call_request"]),text:z.string().max(800)})
]);

type Message={conversation_id:string,seq:number,actor:"human"|"agent",client_event_id:string,kind:"text"|"call_request",text:string,created_at:number};

/** One explicitly enabled private conversation per paired handset.
 * Caller must authenticate, resolve the current pairing and enforce rate limits.
 * No calls, approval changes, LLM executions or external deliveries happen here. */
export class Chat{
 private db:SqlStorage;
 constructor(private storage:DurableObjectStorage){
  this.db=storage.sql;
  this.db.exec("CREATE TABLE IF NOT EXISTS chat_messages(conversation_id TEXT NOT NULL,seq INTEGER NOT NULL,actor TEXT NOT NULL,client_event_id TEXT NOT NULL,kind TEXT NOT NULL,text TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(conversation_id,seq),UNIQUE(conversation_id,actor,client_event_id))");
 }
 /** Called inside the pairing lifecycle or chat disable transaction. */
 clear(){
  this.db.exec("DELETE FROM chat_messages");
  this.db.exec("DELETE FROM mobile WHERE k='chat'");
 }
 private current():string|null {
  const row=this.db.exec<{v:string}>("SELECT v FROM mobile WHERE k='chat'").toArray()[0];
  return row?JSON.parse(row.v):null;
 }
 private revision():number {
  const row=this.db.exec<{v:string}>("SELECT v FROM mobile WHERE k='chat_revision'").toArray()[0];
  return row?JSON.parse(row.v):0;
 }
 private state(id:string|null){return response({enabled:id!==null,conversation_id:id,revision:this.revision()});}
 command(agent:boolean,data:unknown){
  const parsed=command.safeParse(data);
  if(!parsed.success)return fault(400,"invalid");
  const c=parsed.data;
  if(c.op==="status")return this.state(this.current());
  if(c.op==="enable"||c.op==="disable"){
   if(agent)return fault(403,"forbidden");
   return this.storage.transactionSync(()=>{
    const revision=this.revision();
    if(c.expected_revision!==revision)return fault(409,"stale_chat_revision");
    let id=this.current();
    if(c.op==="disable"&&id!==null){
     this.clear();id=null;
     this.db.exec("INSERT OR REPLACE INTO mobile VALUES('chat_revision',?)",JSON.stringify(revision+1));
    }else if(c.op==="enable"&&id===null){
     this.clear();id=crypto.randomUUID();
     this.db.exec("INSERT INTO mobile VALUES('chat',?)",JSON.stringify(id));
     this.db.exec("INSERT OR REPLACE INTO mobile VALUES('chat_revision',?)",JSON.stringify(revision+1));
    }
    return this.state(id);
   });
  }
  const id=this.current();
  if(id===null||c.conversation_id!==id)return fault(409,"chat_not_current");
  if(c.op==="list"){
   const rows=this.db.exec<Message>("SELECT * FROM chat_messages WHERE conversation_id=? AND seq>? ORDER BY seq LIMIT ?",id,c.after,c.limit+1).toArray();
   const has_more=rows.length>c.limit,items=rows.slice(0,c.limit);
   return response({conversation_id:id,items,next_after:items.at(-1)?.seq??c.after,has_more});
  }
  // Plain text only, including no control characters apart from newlines/tabs.
  // An explicit call request is a transcript event, never a dial or grant.
  if(c.kind==="call_request"?c.text!=="":(!c.text.trim()||utf8.encode(c.text).byteLength>800||/[\x00-\x08\x0b-\x1f\x7f\p{Surrogate}]/u.test(c.text)))return fault(400,"invalid");
  const actor=agent?"agent":"human";
  return this.storage.transactionSync(()=>{
   const prior=this.db.exec<Message>("SELECT * FROM chat_messages WHERE conversation_id=? AND actor=? AND client_event_id=?",id,actor,c.client_event_id).toArray()[0];
   if(prior)return prior.kind===c.kind&&prior.text===c.text?response({message:prior,duplicate:true}):fault(409,"conflict");
   const last=this.db.exec<{seq:number}>("SELECT seq FROM chat_messages WHERE conversation_id=? ORDER BY seq DESC LIMIT 1",id).toArray()[0]?.seq??0;
   if(last>=CAPACITY)return fault(409,"chat_capacity");
   const message:Message={conversation_id:id,seq:last+1,actor,client_event_id:c.client_event_id,kind:c.kind,text:c.text,created_at:Date.now()};
   this.db.exec("INSERT INTO chat_messages VALUES(?,?,?,?,?,?,?)",id,message.seq,actor,c.client_event_id,c.kind,c.text,message.created_at);
   return response({message,duplicate:false});
  });
 }
}
