import {fault,object,response} from "./http";

export type Session = {
  id:string; expires:number; agent:number; phone:number;
  alert?:string; offer?:string; answer?:string; ended?:boolean;
};

// Called synchronously inside the paired device's Durable Object. Full ICE
// gathering precedes each SDP upload. No candidate forwarding URLs or trickle.
export function voice(sql:SqlStorage,agent:boolean,input:unknown,notify?:(session:Session)=>string) {
  const {op,id,sdp}=object(input,["op","id","sdp"]);
  const now=Date.now();
  const row=sql.exec<{v:string}>("SELECT v FROM mobile WHERE k='voice'").toArray()[0];
  let s:Session|undefined=row && JSON.parse(row.v);
  const save=(value:Session)=>sql.exec("INSERT OR REPLACE INTO mobile VALUES('voice',?)",JSON.stringify(value));
  if(s && (now>=s.expires || now>=s.agent || now>=s.phone)){
    sql.exec("DELETE FROM mobile WHERE k='voice'");
    s=undefined;
  }
  if(op==="reserve" && agent){
    if(s && !s.ended)return fault(409,"busy");
    const next={id:crypto.randomUUID(),expires:now+45000,agent:now+15000,phone:now+45000};
    save(next);
    return response({id:next.id});
  }
  if(op==="incoming" && !agent)
    return response(s?.offer && !s.answer?{id:s.id,expires:s.expires}:{id:null});
  if(!s || s.id!==id || s.ended)return fault(410,"gone");
  if(op==="end"){
    save({...s,offer:undefined,answer:undefined,ended:true});
    return response({ended:true});
  }
  if(op==="offer" || op==="answer"){
    if(agent!==(op==="offer"))return fault(403,"role");
    if(typeof sdp!=="string" || !sdp.startsWith("v=0\r\n") ||
        !/^a=fingerprint:sha-256 /m.test(sdp) || !/^a=candidate:/m.test(sdp) ||
        !/^m=audio /m.test(sdp) || (sdp.match(/^m=/gm)||[]).length!==1 ||
        !/^a=sendrecv\r?$/m.test(sdp))return fault(400,"audio_only");
    if(s[op]!==undefined && s[op]!==sdp)return fault(409,"already_set");
    if(op==="answer" && !s.offer)return fault(409,"no_offer");
    if(op==="answer" && !s.answer)s.expires=now+30000;
    if(op==="offer" && !s.offer)s.alert=notify?.(s)??"unavailable";
    s[op]=sdp;
  }else if(op!=="poll")return fault(400,"operation");
  if(agent)s.agent=now+12000;
  else if(s.answer)s.phone=now+12000;
  save(s);
  return response({alert:agent?s.alert:undefined,sdp:agent?s.answer:s.offer,answered:!!s.answer});
}
