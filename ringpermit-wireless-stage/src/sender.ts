// One sender per Durable Object. Neither assertions nor tokens enter storage.
const endpoint = "https://oauth2.googleapis.com/token";
const scope = "https://www.googleapis.com/auth/firebase.messaging";
const issuer = "ringpermit-fcm-sender@ringpermit-dev.iam.gserviceaccount.com";
const algorithm = {name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"};
const encoder = new TextEncoder();
const encode = (bytes:Uint8Array) => btoa(String.fromCharCode(...bytes))
  .replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
const part = (obj:object) => encode(encoder.encode(JSON.stringify(obj)));
const valid = (token:unknown):token is string =>
  typeof token==="string" && /^[a-zA-Z0-9._~+/-]{1,4096}={0,2}$/.test(token);

export interface SenderEnv {
  FCM_GCP?:{fetch(url:string,init:RequestInit):Promise<Response>};
  FCM_SERVICE_ACCOUNT_JSON?:string;
  FCM_ACCESS_TOKEN?:string;
}

function credential(raw:string){
  if(raw.length>16384)throw Error();
  const c=JSON.parse(raw);
  if(c.type!=="service_account" || c.project_id!=="ringpermit-dev" ||
     c.client_email!==issuer || c.token_uri!==endpoint ||
     typeof c.private_key!=="string" || typeof c.private_key_id!=="string" ||
     !/^[a-f0-9]{40}$/.test(c.private_key_id))throw Error();
  const pem=/^-----BEGIN PRIVATE KEY-----\s+([A-Za-z0-9+/=\r\n]+)-----END PRIVATE KEY-----\s*$/.exec(c.private_key);
  if(!pem)throw Error();
  return {kid:c.private_key_id,bytes:Uint8Array.from(atob(pem[1]),s=>s.charCodeAt(0))};
}

async function exchange(raw:string){
  const {kid,bytes}=credential(raw);
  const key=await crypto.subtle.importKey("pkcs8",bytes,algorithm,false,["sign"]);
  if((key.algorithm as {name:string;modulusLength:number}).modulusLength<2048)throw Error();
  const start=Date.now(),iat=Math.floor(start/1000);
  const body=part({alg:"RS256",typ:"JWT",kid})+"."+part({iss:issuer,scope,aud:endpoint,iat,exp:iat+300});
  const signature=await crypto.subtle.sign(algorithm,key,encoder.encode(body));
  const res=await fetch(endpoint,{
    method:"POST",redirect:"manual",signal:AbortSignal.timeout(5000),
    headers:{"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion:body+"."+encode(new Uint8Array(signature))})
  });
  if(res.status!==200 || !res.body || !res.headers.get("Content-Type")?.startsWith("application/json")){
    await res.body?.cancel();
    throw Error();
  }
  const reader=res.body.getReader(),buffer=new Uint8Array(16384);
  let n=0;
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    if(n+value.length>buffer.length){await reader.cancel();throw Error();}
    buffer.set(value,n);
    n+=value.length;
  }
  const data=JSON.parse(new TextDecoder().decode(buffer.subarray(0,n)));
  if(!valid(data.access_token) || data.token_type!=="Bearer" ||
     !Number.isInteger(data.expires_in) || data.expires_in<120 || data.expires_in>3600 ||
     (data.scope!==undefined && data.scope!==scope))throw Error();
  return {token:data.access_token as string,refresh:start+(data.expires_in-60)*1000};
}

export class Sender {
  private cache?:{token:string;refresh:number};
  private pending?:Promise<string>;
  private retryAt=0;
  private failures=0;
  constructor(private env:SenderEnv){}
  get configured(){
    if("FCM_GCP" in this.env)return typeof this.env.FCM_GCP?.fetch==="function";
    return this.env.FCM_SERVICE_ACCOUNT_JSON!==undefined
      ? !!this.env.FCM_SERVICE_ACCOUNT_JSON && this.env.FCM_ACCESS_TOKEN===undefined
      : valid(this.env.FCM_ACCESS_TOKEN);
  }
  private block(){
    this.cache=undefined;
    this.retryAt=Date.now()+Math.min(300000,30000*2**Math.min(4,this.failures++));
  }
  // Resolve authorization before Mobile rechecks the pairing and expiry.
  async prepare(){
    if(!this.configured || Date.now()<this.retryAt)throw Error("sender unavailable");
    const binding=this.env.FCM_GCP;
    const token=binding?undefined:await this.token();
    return async (device:string,data:Record<string,string>,ttl:number)=>{
      if(Date.now()<this.retryAt)throw Error("sender unavailable");
      const url="https://fcm.googleapis.com/v1/projects/ringpermit-dev/messages:send";
      const headers=new Headers({"Content-Type":"application/json"});
      if(token)headers.set("Authorization","Bearer "+token);
      const init:RequestInit={
        method:"POST",redirect:"manual",signal:AbortSignal.timeout(5000),headers,
        body:JSON.stringify({message:{token:device,data,android:{priority:"HIGH",ttl:ttl+"s"}}})
      };
      try{
        const res=binding?await binding.fetch(url,init):await fetch(url,init);
        this.result(token,res.status);
        return res;
      }catch{
        this.result(token,503);
        throw Error("sender unavailable");
      }
    };
  }
  async token():Promise<string>{
    if("FCM_GCP" in this.env)throw Error("sender unavailable");
    if(!this.configured || Date.now()<this.retryAt)throw Error("sender unavailable");
    if(this.env.FCM_ACCESS_TOKEN)return this.env.FCM_ACCESS_TOKEN;
    if(this.cache && Date.now()<this.cache.refresh)return this.cache.token;
    if(!this.pending){
      this.pending=exchange(this.env.FCM_SERVICE_ACCOUNT_JSON!).then(entry=>{
        this.cache=entry;
        return entry.token;
      }).catch(()=>{
        this.block();
        throw Error("sender unavailable");
      }).finally(()=>{this.pending=undefined;});
    }
    return this.pending;
  }
  result(token:string|undefined,status:number){
    if(token!==undefined && this.cache?.token!==token && this.env.FCM_ACCESS_TOKEN!==token)return;
    if(status===401 || status===403 || status===429 || status>=500){
      if(Date.now()>=this.retryAt)this.block();
    }else if(status===200)this.failures=0;
  }
}
