import {voice} from "./voice";
import {authenticate,readJSON,response,fault,sha256,object} from "./http";
import type {Env} from "./http";
import type {Store,RequestView} from "./store";
const random=()=>crypto.randomUUID().replaceAll("-","")+crypto.randomUUID().replaceAll("-","");
type Binding={digest:string,fcm:string,since:number};
export class Mobile{
 private db:SqlStorage;
 constructor(private ctx:DurableObjectState,private env:Env & {FCM_ACCESS_TOKEN?:string},private store:Store){
  this.db=ctx.storage.sql;
  this.db.exec("CREATE TABLE IF NOT EXISTS mobile(k TEXT PRIMARY KEY,v TEXT)");
  store.onCreated=r=>{
   const device=this.read<Binding>("device");
   if(device?.fcm && this.env.FCM_ACCESS_TOKEN){
    ctx.waitUntil(this.send(r,device).catch(()=>this.write("status",{id:r.id,result:"failed"})));
   }
  };
 }
 read<T>(k:string):T|undefined{
  const row=this.db.exec<{v:string}>("SELECT v FROM mobile WHERE k=?",k).toArray()[0];
  return row?JSON.parse(row.v):undefined;
 }
 write(k:string,v:unknown){this.db.exec("INSERT OR REPLACE INTO mobile VALUES(?,?)",k,JSON.stringify(v));}
 async send(r:RequestView,d:Binding){
  await this.ctx.storage.sync();
  const ttl=Math.floor((Date.parse(r.expires_at)-Date.now())/1000);
  if(ttl<1||this.read<Binding>("device")?.digest!==d.digest||this.store.get(r.id).state!=="pending")return;
  const res=await fetch("https://fcm.googleapis.com/v1/projects/ringpermit-dev/messages:send",{
    method:"POST",redirect:"manual",headers:{Authorization:"Bearer "+this.env.FCM_ACCESS_TOKEN,"Content-Type":"application/json"},
    body:JSON.stringify({message:{token:d.fcm,data:{request_id:r.id},android:{priority:"HIGH",ttl:ttl+"s"}}})
  });
  this.write("status",{id:r.id,result:res.status});
 }
 async route(req:Request,path:string){
  if(req.headers.has("Origin")||req.headers.get("Sec-Fetch-Site")==="cross-site")return fault(403,"forbidden");
  const op=req.method+" "+path;
  if(["POST /invite","POST /revoke","GET /status"].includes(op)){
   if(await authenticate(req,this.env)!=="owner")return fault(403,"forbidden");
   this.store.rate("owner");
   if(path==="/status")return response({paired:!!this.read("device"),registered:!!this.read<Binding>("device")?.fcm,sender:!!this.env.FCM_ACCESS_TOKEN,last:this.read("status")});
   if(path==="/revoke"){this.db.exec("DELETE FROM mobile");return response({revoked:true});}
   if(this.read("device"))return fault(409,"revoke_first");
   const code=random(),digest=await sha256(code);
   this.write("invite",{digest,until:Date.now()+300000});
   return response({code,expires_in:300});
  }
  if(op==="POST /voice-agent"){
   if(await authenticate(req,this.env)!=="agent")return fault(403,"forbidden");
   const input=await readJSON(req);
   this.store.rate("agent");
   if(!this.read("device"))return fault(409,"unpaired");
   return voice(this.db,true,input);
  }
  if(op==="POST /claim"){
   if(await authenticate(req,this.env)!=="agent")return fault(403,"forbidden");
   const {id}=object(await readJSON(req),["id"]);
   if(typeof id!=="string"||!/^[a-f0-9]{32}$/.test(id))return fault(400,"invalid");
   const grant=this.read<number>("sip:"+id);
   if(!grant||grant<=Date.now()||!this.read("device"))return fault(409,"no_grant");
   this.db.exec("DELETE FROM mobile WHERE k=?","sip:"+id);
   return response({id,granted:true,until:grant});
  }
  const token=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.get("Authorization")||"")?.[1];
  if(!token)return fault(401,"unauthorized");
  const digest=await sha256(token);
  if(op==="POST /pair"){
   const secret=random(),hash=await sha256(secret);
   const invite=this.read<{digest:string,until:number}>("invite");
   if(!invite||invite.digest!==digest||invite.until<=Date.now()||this.read("device"))return fault(401,"invalid_invite");
   this.db.exec("DELETE FROM mobile");
   this.write("device",{digest:hash,fcm:"",since:Date.now()});
   return response({secret});
  }
  const data=req.method==="POST"?await readJSON(req):null;
  const d=this.read<Binding>("device");
  if(!d||d.digest!==digest)return fault(401,"revoked");
  this.store.rate("owner");
  if(op==="POST /voice")return voice(this.db,false,data);
  if(op==="POST /unlink"){this.db.exec("DELETE FROM mobile");return response({revoked:true});}
  if(op==="POST /push"){
   const {fcm}=object(data,["fcm"]);
   if(typeof fcm!=="string"||!/^[-_a-zA-Z0-9:]{60,4096}$/.test(fcm))return fault(400,"invalid");
   this.write("device",{...d,fcm});
   return response({sender:!!this.env.FCM_ACCESS_TOKEN});
  }
  if(op==="GET /requests"){
    const items=this.db.exec<{id:string}>("SELECT id FROM requests WHERE created_at>=? AND state='pending' AND expires_at>? ORDER BY created_at DESC LIMIT 100",d.since,Date.now()).toArray();
    return response(items.map(i=>this.store.get(i.id)));
  }
  const id=/^\/requests\/([0-9a-f]{32})\/decision$/.exec(path)?.[1];
  if(req.method==="POST"&&id&&Date.parse(this.store.get(id).created_at)>=d.since){
    const result=this.store.decide(id,data);
    if(result.state==="approved"&&result.title==="SIP callback: ring rp-phone and bridge to rp-agent"){
      this.write("sip:"+id,Math.min(Date.now()+30000,Date.parse(result.expires_at)));
    }
    return response(result);
  }
  return fault(404,"not_found");
 }
}
