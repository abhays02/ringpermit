export interface Env {
  PAIRING_ACCESS?: string;
  HUMAN_OWNER?: string;
  PLUGIN_OAUTH?: string;
  RELAY: DurableObjectNamespace;
  ASSETS?: Fetcher;
  RINGPERMIT_AGENT_TOKEN?: string;
  RINGPERMIT_OWNER_TOKEN?: string;
}
export type Role = "agent" | "owner";
export const MAX_BODY = 16 * 1024;
export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}
export const response = (body: unknown, status = 200, additional: Record<string,string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: {"Content-Type":"application/json", "Cache-Control":"no-store", ...additional} });
export function fault(status:number, code:string): Response {
  return response({error:code},status,status===401?{"WWW-Authenticate":'Bearer realm="RingPermit"'}:status===429?{"Retry-After":"60"}:{});
}
export function protect(input: Response): Response {
  const headers = new Headers(input.headers);
  headers.set("X-Content-Type-Options","nosniff");
  headers.set("X-Frame-Options","DENY");
  headers.set("Referrer-Policy","no-referrer");
  headers.set("Permissions-Policy","camera=(), microphone=(), geolocation=()");
  headers.set("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  return new Response(input.body,{status:input.status,statusText:input.statusText,headers});
}
const validToken = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9._~-]{32,512}$/.test(v);
export const configured = (env:Env):boolean => validToken(env.RINGPERMIT_AGENT_TOKEN) && validToken(env.RINGPERMIT_OWNER_TOKEN) && env.RINGPERMIT_AGENT_TOKEN !== env.RINGPERMIT_OWNER_TOKEN && !!env.RELAY;
export async function sha256(text:string): Promise<string> {
  const data = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text));
  return Array.from(new Uint8Array(data), b=>b.toString(16).padStart(2,"0")).join("");
}
export async function authenticate(request:Request,env:Env): Promise<Role> {
  if (!configured(env)) throw new HttpError(503,"not_configured");
  const match = /^Bearer ([A-Za-z0-9._~-]{32,512})$/.exec(request.headers.get("Authorization") || "");
  if (!match) throw new HttpError(401,"unauthorized");
  const encode = (s:string)=>crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  const [actual,a,o] = await Promise.all([encode(match[1]),encode(env.RINGPERMIT_AGENT_TOKEN!),encode(env.RINGPERMIT_OWNER_TOKEN!)]);
  // Cloudflare exposes timingSafeEqual via its WebCrypto implementation.
  const agent = crypto.subtle.timingSafeEqual(actual,a);
  const owner = crypto.subtle.timingSafeEqual(actual,o);
  if (!agent && !owner) throw new HttpError(401,"unauthorized");
  const origin = request.headers.get("Origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("Sec-Fetch-Site")==="cross-site")
    throw new HttpError(403,"cross_site");
  return agent?"agent":"owner";
}

export type Endpoint = { action:"create"|"list"|"get"|"cancel"|"decide"|"mcp"; id?:string; roles:Role[] };
export function endpoint(path:string,method:string):Endpoint|null {
  if(path==="/mcp") return {action:"mcp",roles:["agent"]};
  if(path==="/api/v1/requests"){
    if(method==="POST") return {action:"create",roles:["agent"]};
    if(method==="GET") return {action:"list",roles:["owner"]};
    throw new HttpError(405,"method_not_allowed");
  }
  const match=/^\/api\/v1\/requests\/([0-9a-f]{32})(?:\/(cancel|decision))?$/.exec(path);
  if(match){
    const id=match[1],op=match[2];
    if(!op&&method==="GET")return {action:"get",id,roles:["agent","owner"]};
    if(op==="cancel"&&method==="POST")return {action:"cancel",id,roles:["agent","owner"]};
    if(op==="decision"&&method==="POST")return {action:"decide",id,roles:["owner"]};
    throw new HttpError(405,"method_not_allowed");
  }
  return null;
}

export async function boundedText(request:Request):Promise<string>{
  const len=request.headers.get("Content-Length");
  if(len!==null&&(!/^\d+$/.test(len)||Number(len)>MAX_BODY))throw new HttpError(413,"payload_too_large");
  const reader=request.body?.getReader();
  if(!reader) return "";
  let count=0;
  const chunks:Uint8Array[]=[];
  try{
    for(;;){
      const chunk=await reader.read();
      if(chunk.done)break;
      count+=chunk.value.byteLength;
      if(count>MAX_BODY){await reader.cancel();throw new HttpError(413,"payload_too_large");}
      chunks.push(chunk.value);
    }
  }finally{reader.releaseLock();}
  const bytes=new Uint8Array(count);let offset=0;
  for(const part of chunks){bytes.set(part,offset);offset+=part.byteLength;}
  try{return new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{throw new HttpError(400,"invalid_json");}
}

// Reject every repeated object key, including case variants; reject excessive
// nesting before JSON.parse; final syntax is still validated by JSON.parse.
export function strictJSON(text:string):unknown {
  let p=0;
  const ws=()=>{while(p<text.length&&/[ \t\r\n]/.test(text[p]))p++;};
  const bad=()=>{throw new HttpError(400,"invalid_json");};
  function str():string {
    if(text[p++]!=='"')bad();
    const start=p-1;
    while(p<text.length){
      const c=text[p++];
      if(c==="\\"){p++;continue;}
      if(c==='"'){try{return JSON.parse(text.slice(start,p));}catch{bad();}}
    }
    return bad() as never;
  }
  function value(depth:number):void{
    if(depth>32)bad();ws();
    if(text[p]==="{"){
      p++;ws();const seen=new Set<string>();
      if(text[p]==="}"){p++;return;}
      for(;;){
        ws();const key=str().toLowerCase();if(seen.has(key))bad();seen.add(key);
        ws();if(text[p++]!==":")bad();value(depth+1);ws();
        const c=text[p++];if(c==="}")return;if(c!==",")bad();
      }
    }
    if(text[p]==="["){
      p++;ws();if(text[p]==="]"){p++;return;}
      for(;;){value(depth+1);ws();const c=text[p++];if(c==="]")return;if(c!==",")bad();}
    }
    if(text[p]==='"'){str();return;}
    const start=p;while(p<text.length&&!/[ \t\r\n,}\]]/.test(text[p]))p++;
    if(start===p)bad();
  }
  try{value(0);ws();if(p!==text.length)bad();return JSON.parse(text);}catch(e){if(e instanceof HttpError)throw e;return bad();}
}
export async function readJSON(request:Request):Promise<unknown>{
  if(request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase()!=="application/json")throw new HttpError(415,"unsupported_media_type");
  return strictJSON(await boundedText(request));
}
export function object(input:unknown,allowed:string[]):Record<string,unknown>{
  if(input===null||typeof input!=="object"||Array.isArray(input))throw new HttpError(400,"invalid_input");
  const v=input as Record<string,unknown>;
  if(Object.keys(v).some(k=>!allowed.includes(k)))throw new HttpError(400,"invalid_input");
  return v;
}
