import {z} from "zod";
import {fault,response} from "./http";

const key={task:z.string().regex(/^[A-Za-z0-9_.-]{1,80}$/),id:z.uuid()};
const text=z.string().max(800).refine(s=>!!s.trim()&&!/[\x00-\x1f]/.test(s));
const command=z.discriminatedUnion("op",[
 z.strictObject({op:z.literal("ask"),...key,question:text}),
 z.strictObject({op:z.literal("list")}),
 z.strictObject({op:z.literal("answer"),...key,text,source:z.enum(["speech","typed"])}),
 z.strictObject({op:z.enum(["get","cancel","decline"]),...key})
]);
type Turn={task:string,id:string,question:string,expires:number,state:string,text?:string,source?:string};

// Invoked synchronously after role and pairing checks in the singleton.
// Clearing mobile on unlink/revoke also clears this pairing's conversation.
export function thread(db:SqlStorage,agent:boolean,data:unknown,now=Date.now()){
 const parsed=command.safeParse(data);
 if(!parsed.success)return fault(400,"invalid");
 const c=parsed.data;
 if(agent!==["ask","get","cancel"].includes(c.op))return fault(403,"forbidden");
 const row=db.exec<{v:string}>("SELECT v FROM mobile WHERE k='turns'").toArray()[0];
 const turns:Turn[]=row?JSON.parse(row.v):[];
 for(const t of turns)if(t.state==="pending"&&t.expires<=now)t.state="expired";
 if(c.op==="list")return response({items:turns});
 let turn=turns.find(t=>t.id===c.id);
 if(c.op==="ask"){
  if(turn)return turn.task===c.task&&turn.question===c.question?response(turn):fault(409,"conflict");
  if(turns.length>=100)return fault(409,"thread_capacity");
  turn={task:c.task,id:c.id,question:c.question,expires:now+900000,state:"pending"};
  turns.push(turn);
 }else{
  if(!turn||turn.task!==c.task)return fault(404,"not_found");
  if(c.op==="get")return response(turn);
  const state=c.op==="answer"?"answered":c.op==="cancel"?"cancelled":"declined";
  if(turn.state!=="pending"){
   const same=turn.state===state&&(c.op!=="answer"||(turn.text===c.text&&turn.source===c.source));
   return same?response(turn):fault(409,"closed");
  }
  turn.state=state;
  if(c.op==="answer"){turn.text=c.text;turn.source=c.source}
 }
 db.exec("INSERT OR REPLACE INTO mobile VALUES('turns',?)",JSON.stringify(turns));
 return response(turn);
}
