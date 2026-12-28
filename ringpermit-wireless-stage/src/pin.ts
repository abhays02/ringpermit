import {fault,readJSON,type Env} from "./http";

const origin="https://ringpermit-private-stage.shuklaabhay075.workers.dev";
export const ownerPath=(p:string)=>["/owner","/owner.js","/owner/invite"].includes(p);
const html=`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pair my phone · RingPermit</title><script defer src="/owner.js"></script>
<main><h1>Pair my phone</h1><p>RingPermit · Private stage</p>
<p>Open RingPermit and use this Worker URL</p><p>${origin}</p>
<p>Creating a new code replaces any pending code. Never share either code.</p>
<p><label>Owner ID <input id="user" autocomplete="off" maxlength="64"></label></p>
<p><label>One-use passphrase <input type="password" autocomplete="off" id="pass" maxlength="128"></label></p>
<button disabled id="issue">Create a five-minute pairing code</button>
<p role="status" id="status"></p><code id="result" translate="no"></code>
<p><button id="hide" hidden>Hide code</button></p></main></html>`;
const script=`
const el=id=>document.getElementById(id);
const clear=()=>{el("result").textContent="";el("pass").value="";el("user").value="";el("hide").hidden=true};
el("hide").onclick=clear;
addEventListener("pagehide",clear);
el("issue").disabled=false;
el("issue").onclick=async()=>{
 const body=JSON.stringify({id:el("user").value,pin:el("pass").value});
 clear();el("issue").disabled=true;
 try{
  const r=await fetch("/owner/invite",{method:"POST",credentials:"omit",redirect:"error",cache:"no-store",
   headers:{"Content-Type":"application/json","X-RingPermit-Action":"invite"},body});
  if(!r.ok){
   el("status").textContent=r.status===429?"Locked. Wait at least 30 minutes.":r.status===409?"Access used or phone already paired.":"Access refused. Check your setup.";
   el("issue").disabled=r.status!==403;return;
  }
  const {code}=await r.json();
  if(!/^[a-f0-9]{64}$/.test(code))throw Error();
  el("status").textContent="Enter this once in RingPermit within five minutes.";
  el("result").textContent=code;el("hide").hidden=false;setTimeout(clear,300000);
 }catch{el("status").textContent="Result unknown. Check before trying again."}
};`;

const digest=(id:string,pin:string)=>crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([id,pin])));
export async function pairing(req:Request,env:Env,ctx:DurableObjectState,issue:()=>Promise<Response>){
 const url=new URL(req.url);
 if(url.origin!==origin||url.search)return fault(403,"forbidden");
 const path=url.pathname;
 if(req.method==="GET"&&(path==="/owner"||path==="/owner.js")){
  const js=path.endsWith(".js");
  return new Response(js?script:html,{headers:{"Content-Type":js?"text/javascript":"text/html;charset=utf-8","Cache-Control":"no-store"}});
 }
 if(req.method!=="POST"||path!=="/owner/invite"||req.headers.get("Origin")!==origin||
    req.headers.get("X-RingPermit-Action")!=="invite"||req.headers.has("Cookie")||req.headers.has("Authorization")||
    (req.headers.get("Sec-Fetch-Site")??"same-origin")!=="same-origin")return fault(403,"forbidden");
 const denied=()=>fault(403,"access_denied");
 let c;
 try{c=JSON.parse(env.PAIRING_ACCESS??"")}catch{return denied()}
 if(!c||typeof c.id!=="string"||!/^[-\w.]{3,64}$/.test(c.id)||typeof c.pin!=="string"||
    !/^[!-~]{20,128}$/.test(c.pin)||!/[a-zA-Z]/.test(c.pin)||!/[0-9]/.test(c.pin)||
    new Set(c.pin).size<12||c.pin===env.RINGPERMIT_OWNER_TOKEN||c.pin===env.RINGPERMIT_AGENT_TOKEN||
    !Number.isSafeInteger(c.expires))return denied();
 const data=await readJSON(req) as Record<string,unknown>;
 if(!data||typeof data.id!=="string"||typeof data.pin!=="string"||Object.keys(data).length!==2)return denied();
 const [expected,actual]=await Promise.all([digest(c.id,c.pin),digest(data.id,data.pin)]);
 return ctx.blockConcurrencyWhile(async()=>{
  const now=Math.floor(Date.now()/1000);
  if(c.expires<=now||c.expires>now+86400)return denied();
  const db=ctx.storage.sql;
  db.exec("CREATE TABLE IF NOT EXISTS pairing_guard(id INTEGER PRIMARY KEY, failures INTEGER, until_s INTEGER, consumed INTEGER)");
  const prior=db.exec<{failures:number,until_s:number,consumed:number}>("SELECT * FROM pairing_guard WHERE id=1").toArray()[0];
  if(prior&&prior.until_s>now)return fault(429,"locked");
  if(prior&&prior.consumed>=c.expires)return fault(409,"used");
  if(!crypto.subtle.timingSafeEqual(expected,actual)){
   const n=(prior&&!prior.until_s?prior.failures:0)+1;
   db.exec("INSERT OR REPLACE INTO pairing_guard VALUES(1,?,?,?)",n,n>=5?now+1800:0,prior?.consumed??0);
   return denied();
  }
  db.exec("INSERT OR REPLACE INTO pairing_guard VALUES(1,0,0,?)",c.expires);
  return issue();
 });
}
