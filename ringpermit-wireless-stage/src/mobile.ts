import {Chat} from "./chat";
import {thread} from "./thread";
import {Sender,type SenderEnv} from "./sender";
import {voice,type Session} from "./voice";
import {authenticate,readJSON,response,fault,sha256,object} from "./http";
import type {Env} from "./http";
import type {Store,RequestView} from "./store";
const random=()=>crypto.randomUUID().replaceAll("-","")+crypto.randomUUID().replaceAll("-","");
type Binding={digest:string,fcm:string,since:number};
export class Mobile{
 private sender:Sender;
 private db:SqlStorage;
 private chat:Chat;
 constructor(private ctx:DurableObjectState,private env:Env & SenderEnv,private store:Store){
  this.sender=new Sender(env);
  this.db=ctx.storage.sql;
  this.db.exec("CREATE TABLE IF NOT EXISTS mobile(k TEXT PRIMARY KEY,v TEXT)");
  this.chat=new Chat(ctx.storage);
  store.onCreated=r=>{
   const device=this.read<Binding>("device");
   if(device?.fcm && this.sender.configured){
    ctx.waitUntil(this.send(r,device).catch(()=>this.write("status",{id:r.id,result:"failed"})));
   }
  };
 }
 read<T>(k:string):T|undefined{
  const row=this.db.exec<{v:string}>("SELECT v FROM mobile WHERE k=?",k).toArray()[0];
  return row?JSON.parse(row.v):undefined;
 }
 write(k:string,v:unknown){this.db.exec("INSERT OR REPLACE INTO mobile VALUES(?,?)",k,JSON.stringify(v));}
 queueVoice(session:Session):string {
  const device=this.read<Binding>("device");
  if(!this.sender.configured)return "sender_missing";
  if(!device?.fcm)return "device_unregistered";
  const now=Date.now();
  if(now<(this.read<number>("voiceCooldown")??0))return "rate_limited";
  this.write("voiceCooldown",now+60000);
  // The offer and queue marker are written synchronously before storage.sync resolves.
  this.ctx.waitUntil(this.sendVoice(session.id,device));
  return "queued";
 }
 async sendVoice(id:string,device:Binding){
  await this.ctx.storage.sync();
  const current=()=>{
   const s=this.read<Session>("voice"),d=this.read<Binding>("device");
   if(!s || s.id!==id || !s.offer || s.answer || s.ended || s.alert!=="queued" ||
      d?.digest!==device.digest || d.fcm!==device.fcm)return;
   return s;
  };
  if(!current())return;
  let deliver:Awaited<ReturnType<Sender["prepare"]>>;
  try{deliver=await this.sender.prepare();}
  catch{
   const failed=current();
   if(failed)this.write("voice",{...failed,alert:"send_failed"});
   return;
  }
  const s=current();
  if(!s)return;
  const ttl=Math.floor((s.expires-Date.now())/1000);
  let alert="expired";
  if(ttl>=1 && s.agent>Date.now()){
   try{
    const res=await deliver(device.fcm,{voice_id:id,expires_ms:String(s.expires)},ttl);
    alert=res.ok?"provider_accepted":"provider_rejected";
   }catch{alert="send_failed";}
  }
  const latest=current();
  if(latest)this.write("voice",{...latest,alert});
 }
 async send(r:RequestView,d:Binding,valid=()=>true){
  await this.ctx.storage.sync();
  const deliver=await this.sender.prepare();
  const current=this.read<Binding>("device");
  const ttl=Math.floor((Date.parse(r.expires_at)-Date.now())/1000);
  if(!valid()||ttl<1||current?.digest!==d.digest||current.fcm!==d.fcm||this.store.get(r.id).state!=="pending")return;
  const res=await deliver(d.fcm,{request_id:r.id},ttl);
  if(this.read<Binding>("device")?.digest===d.digest)this.write("status",{id:r.id,result:res.status});
  return res.ok;
 }
 async completion(key:string,iat:number,exp:number){
  const consent=this.read<number>("pluginConsent");
  const device=this.read<Binding>("device");
  if(!device?.fcm||!consent||iat*1000<consent)return "consent_required";
  if(!this.sender.configured)return "sender_missing";
  const valid=()=>this.read<number>("pluginConsent")===consent&&Date.now()<exp*1000
    &&this.read<Binding>("device")?.digest===device.digest;
  if((this.read<number>("pluginNext")??0)>Date.now()&&this.read<string>("pluginLast")!==key)return "rate_limited";
  let fresh=false;
  const request=await this.store.create(key,{title:"Task complete: acknowledge receipt",expires_in_seconds:120},{
   beforeInsert:()=>{
    if(!valid())throw new Error();
    if((this.read<number>("pluginNext")??0)>Date.now())throw new Error();
    // Reserve most of the bounded approval ledger for non-plugin requests.
    const count=this.read<number>("pluginCount")??0;
    if(count>=100)throw new Error();
    this.write("pluginCount",count+1);
    this.write("pluginNext",Date.now()+60000);
    this.write("pluginLast",key);
    fresh=true;
   }
  });
  if(!fresh)return "duplicate_no_send";
  let sent:boolean|undefined;
  try{
   sent=await this.send(request,device,valid);
   if(sent)return "provider_accepted";
   return sent===false?"provider_rejected":"cancelled";
  }finally{
   if(!sent&&this.store.get(request.id).state==="pending")this.store.cancel(request.id);
  }
 }
 private consent(enabled:boolean){
   if(enabled&&!this.read<Binding>("device")?.fcm)return fault(409,"unregistered");
   this.write("pluginConsent",enabled?Date.now():0);
   return response({enabled});
 }
 pinInvite(){return this.deviceAction(false)}
 private clearPairing(){
  this.ctx.storage.transactionSync(()=>{this.chat.clear();this.db.exec("DELETE FROM mobile");});
 }
 private async deviceAction(revoke:boolean){
   if(revoke){this.clearPairing();return response({revoked:true});}
   const code=random(),digest=await sha256(code);
   if(this.read("device"))return fault(409,"revoke_first");
   this.write("invite",{digest,until:Date.now()+300000});
   return response({code,expires_in:300});
 }
 async confirmDevice(action:"invite"|"revoke"|"enable"|"disable",time:number){
  // Kept outside mobile so a successful unlink or revoke cannot reset replay protection.
  this.db.exec("CREATE TABLE IF NOT EXISTS human_guard(id INTEGER PRIMARY KEY, auth INTEGER, window INTEGER, attempts INTEGER)");
  const now=Math.floor(Date.now()/60000);
  const prior=this.db.exec<{auth:number,window:number,attempts:number}>("SELECT * FROM human_guard WHERE id=1").toArray()[0];
  if(prior&&time<=prior.auth)return fault(409,"reauthenticate");
  const attempts=prior&&prior.window>=now?prior.attempts+1:1;
  if(attempts>5)return fault(429,"rate_limited");
  this.db.exec("INSERT OR REPLACE INTO human_guard VALUES(1,?,?,?)",time,now,attempts);
  if(action==="invite")return this.ctx.blockConcurrencyWhile(()=>this.deviceAction(false));
  if(action==="revoke")return this.deviceAction(true);
  if(!this.env.PLUGIN_OAUTH)return fault(409,"plugin_disabled");
  return this.consent(action==="enable");
 }
 async route(req:Request,path:string){
  if(req.headers.has("Origin")||req.headers.get("Sec-Fetch-Site")==="cross-site")return fault(403,"forbidden");
  const op=req.method+" "+path;
  if(op==="POST /plugin-consent"&&this.env.PLUGIN_OAUTH){
   if(await authenticate(req,this.env)!=="owner")return fault(403,"forbidden");
   this.store.rate("owner");
   const {enabled}=object(await readJSON(req),["enabled"]);
   if(typeof enabled!=="boolean")return fault(400,"invalid");
   return this.consent(enabled);
  }
  if(["POST /invite","POST /revoke","GET /status"].includes(op)){
   if(await authenticate(req,this.env)!=="owner")return fault(403,"forbidden");
   this.store.rate("owner");
   if(path==="/status")return response({paired:!!this.read("device"),registered:!!this.read<Binding>("device")?.fcm,sender:this.sender.configured,last:this.read("status")});
   return this.deviceAction(path==="/revoke");
  }
  if(op==="POST /chat-agent"){
   if(await authenticate(req,this.env)!=="agent")return fault(403,"forbidden");
   const device=this.read<Binding>("device");
   if(!device)return fault(409,"unpaired");
   const command=await readJSON(req);
   if(this.read<Binding>("device")?.digest!==device.digest)return fault(409,"unpaired");
   this.store.rate("agent");
   return this.chat.command(true,command);
  }
  if(op==="POST /thread-agent"){
   if(await authenticate(req,this.env)!=="agent")return fault(403,"forbidden");
   const command=await readJSON(req);
   this.store.rate("agent");
   if(!this.read("device"))return fault(409,"unpaired");
   return thread(this.db,true,command);
  }
  if(op==="POST /voice-agent"){
   if(await authenticate(req,this.env)!=="agent")return fault(403,"forbidden");
   const input=await readJSON(req);
   this.store.rate("agent");
   if(!this.read("device"))return fault(409,"unpaired");
   return voice(this.db,true,input,s=>this.queueVoice(s));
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
   this.ctx.storage.transactionSync(()=>{this.chat.clear();this.db.exec("DELETE FROM mobile");this.write("device",{digest:hash,fcm:"",since:Date.now()});});
   return response({secret});
  }
  const data=req.method==="POST"?await readJSON(req):null;
  const d=this.read<Binding>("device");
  if(!d||d.digest!==digest)return fault(401,"revoked");
  this.store.rate("owner");
  if(op==="POST /chat")return this.chat.command(false,data);
  if(op==="POST /thread")return thread(this.db,false,data);
  if(op==="POST /voice")return voice(this.db,false,data);
  if(op==="POST /unlink"){this.clearPairing();return response({revoked:true});}
  if(op==="POST /push"){
   const {fcm}=object(data,["fcm"]);
   if(typeof fcm!=="string"||!/^[-_a-zA-Z0-9:]{60,4096}$/.test(fcm))return fault(400,"invalid");
   this.write("device",{...d,fcm});
   return response({sender:this.sender.configured});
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
