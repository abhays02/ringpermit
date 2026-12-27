import {decodeProtectedHeader,importX509,jwtVerify} from "jose";
import {z} from "zod";
import {fault,readJSON,type Env} from "./http";
import type {Mobile} from "./mobile";

export const humanPath="/human/device";
const project="ringpermit-dev";
const certURL="https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
const config=z.strictObject({
 origin:z.string().refine(s=>s.startsWith("https://")&&new URL(s).origin===s),
 uid:z.string().min(1).max(128),email:z.email()
});
const action=z.strictObject({action:z.enum(["invite","revoke","enable","disable"]),confirmed:z.literal(true)});
let cache:{keys:Record<string,string>,until:number}|undefined;
let retry=0;
let loading:Promise<void>|undefined;
async function loadKeys(now:number){
  if(now<retry)throw Error();
  retry=now+10000;
  const res=await fetch(certURL,{redirect:"manual",signal:AbortSignal.timeout(5000)});
  if(!res.ok)throw Error();
  const ttl=Number(res.headers.get("cache-control")?.match(/\bmax-age=(\d+)/i)?.[1]??0);
  const age=Number(res.headers.get("age")??0);
  if(!Number.isSafeInteger(age)||age<0||ttl<=age)throw Error();
  cache={keys:z.record(z.string(),z.string()).parse(await res.json()),until:now+1000*Math.min(300,ttl-age)};
}
async function publicKey(token:string){
 const {kid,alg}=decodeProtectedHeader(token);
 if(alg!=="RS256"||!kid||!/^[a-zA-Z0-9_-]{1,128}$/.test(kid))throw Error();
 const now=Date.now();
 if(!cache||cache.until<=now){
  loading??=loadKeys(now).finally(()=>{loading=undefined});
  await loading;
  if(!cache)throw Error();
 }
 if(!Object.hasOwn(cache.keys,kid))throw Error();
 return importX509(cache.keys[kid],"RS256");
}

export async function human(req:Request,env:Env,mobile:Mobile){
 if(!env.HUMAN_OWNER)return fault(404,"not_found");
 const cfg=config.parse(JSON.parse(env.HUMAN_OWNER));
 const url=new URL(req.url);
 if(url.href!=="https://ringpermit-private-stage.shuklaabhay075.workers.dev"+humanPath||
    req.headers.get("Origin")!==cfg.origin||req.headers.has("Cookie"))return fault(403,"forbidden");
 const cors=(r:Response)=>{
  r.headers.set("Access-Control-Allow-Origin",cfg.origin);
  r.headers.set("Vary","Origin");
  r.headers.set("Access-Control-Allow-Methods","POST");
  r.headers.set("Access-Control-Allow-Headers","Authorization, Content-Type, X-RingPermit-Confirm");
  r.headers.set("Cache-Control","no-store");
  return r;
 };
 if(req.method==="OPTIONS")return cors(new Response(null,{status:204}));
 if(req.method!=="POST"||req.headers.get("X-RingPermit-Confirm")!=="device")return cors(fault(403,"forbidden"));
 const input=action.safeParse(await readJSON(req));
 if(!input.success)return cors(fault(400,"invalid_confirmation"));
 const token=req.headers.get("Authorization")?.match(/^Bearer ([\w.-]{1,8192})$/)?.[1];
 let time:number;
 try{
  if(!token)throw Error();
  const {payload:p}=await jwtVerify(token,await publicKey(token),{
   algorithms:["RS256"],issuer:"https://securetoken.google.com/"+project,audience:project,
   subject:cfg.uid,requiredClaims:["exp","iat","auth_time"],maxTokenAge:120
  });
  const firebase=z.object({sign_in_provider:z.literal("google.com"),tenant:z.never().optional()});
  time=z.number().int().parse(p.auth_time);
  if(p.aud!==project||p.email!==cfg.email||p.email_verified!==true||!firebase.safeParse(p.firebase).success||
     !Number.isSafeInteger(p.iat)||!Number.isSafeInteger(p.exp)||time>p.iat!||time*1000<=Date.now()-120000||
     p.exp!-p.iat!>3600)throw Error();
 }catch{return cors(fault(403,"authentication_failed"));}
 return cors(await mobile.confirmDevice(input.data.action,time));
}
