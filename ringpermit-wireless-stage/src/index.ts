import {ownerPath,pairing} from "./pin";
import {human,humanPath} from "./human";
import {plugin, resource, discovery} from "./plugin";
import { Mobile } from "./mobile";
import { DurableObject } from "cloudflare:workers";
import { Store } from "./store";
import { mcpRequest } from "./mcp";
import {
 authenticate, configured, endpoint, fault, HttpError, protect, readJSON, response,
} from "./http";
import type { Env } from "./http";
const healthy={status:"ok",mode:"edge-alpha",phone_delivery:"not_configured"};
const singleton="single-tenant-v1";
const unsupported=(p:string)=>p==="/a2a"||p.startsWith("/a2a/")||p==="/.well-known/agent-card.json";
const dynamic=(p:string)=>p==="/api"||p.startsWith("/api/")||p==="/mcp"||p.startsWith("/mcp/");
const parsePage=(s:string|null,fallback:number)=>{
 if(s===null)return fallback;
 if(!/^\d+$/.test(s)||s.length>4)throw new HttpError(400,"invalid_input");
 return Number(s);
};
function onError(e:unknown):Response{
 if(e instanceof HttpError)return fault(e.status,e.code);
 // Do not leak request data, credentials, SQL text, stack or exception details.
 return fault(503,"relay_unavailable");
}

export class RingPermitStore extends DurableObject<Env> {
 private mobile:Mobile;
 private readonly store:Store;
 constructor(ctx:DurableObjectState,env:Env){
   super(ctx,env);
   this.store=new Store(ctx.storage);
   this.mobile=new Mobile(ctx,env,this.store);
 }
 async fetch(request:Request):Promise<Response>{
   try {
     const url=new URL(request.url);
     if(ownerPath(url.pathname))return await pairing(request,this.env,this.ctx,()=>this.mobile.pinInvite());
     if(url.pathname===humanPath)return await human(request,this.env,this.mobile);
     if(url.pathname===resource||url.pathname===discovery)return await plugin(request,this.env,this.mobile);
     if(url.pathname.startsWith("/mobile/"))return await this.mobile.route(request,url.pathname.slice(7));
     if(url.pathname==="/readyz"&&request.method==="GET")return configured(this.env)?response(healthy):fault(503,"not_configured");
     const ep=endpoint(url.pathname,request.method);
     if(!ep)return fault(404,"not_found");
     // Recheck independently in the Durable Object; the Worker never passes
     // model or client headers as trusted roles.
     const role=await authenticate(request,this.env);
     if(!ep.roles.includes(role))return fault(403,"forbidden");
     this.store.rate(role);
     switch(ep.action){
       case "create":return response(await this.store.create(request.headers.get("Idempotency-Key"),await readJSON(request)),201);
       case "get":return response(this.store.get(ep.id!));
       case "cancel":return response(this.store.cancel(ep.id!));
       case "decide":return response(this.store.decide(ep.id!,await readJSON(request)));
       case "list":{
         for(const key of url.searchParams.keys())if(key!=="limit"&&key!=="offset")throw new HttpError(400,"invalid_input");
         if(url.searchParams.getAll("limit").length>1||url.searchParams.getAll("offset").length>1)throw new HttpError(400,"invalid_input");
         return response(this.store.list(parsePage(url.searchParams.get("limit"),100),parsePage(url.searchParams.get("offset"),0)));
       }
       case "mcp":return await mcpRequest(request,this.store);
     }
   }catch(e){return onError(e);}
 }
}

const worker={
 async fetch(request:Request,env:Env):Promise<Response>{
   try{
     const url=new URL(request.url),path=url.pathname;
     if(path==="/healthz"||path==="/readyz"){
       if(request.method!=="GET")return protect(fault(405,"method_not_allowed"));
       if(path==="/healthz")return protect(response(healthy));
       if(!configured(env))return protect(fault(503,"not_configured"));
       const stub=env.RELAY.get(env.RELAY.idFromName(singleton));
       return protect(await stub.fetch(request));
     }
     if((path.startsWith("/mobile/")||ownerPath(path)||path===humanPath||path===resource||path===discovery) && configured(env))return protect(await env.RELAY.get(env.RELAY.idFromName(singleton)).fetch(request));
     if(unsupported(path))return protect(fault(501,"a2a_not_implemented"));
     // Known dynamic routes fail closed, never fall through to a static asset.
     if(dynamic(path)){
       const ep=endpoint(path,request.method);
       if(!ep)return protect(fault(404,"not_found"));
       const role=await authenticate(request,env);
       if(!ep.roles.includes(role))return protect(fault(403,"forbidden"));
       const len=request.headers.get("Content-Length");
       if(len!==null&&(!/^\d+$/.test(len)||Number(len)>16384))return protect(fault(413,"payload_too_large"));
       const stub=env.RELAY.get(env.RELAY.idFromName(singleton));
       const result=await stub.fetch(request);
       const headers=new Headers(result.headers);headers.set("Cache-Control","no-store");
       return protect(new Response(result.body,{status:result.status,statusText:result.statusText,headers}));
     }
     if(request.method!=="GET"&&request.method!=="HEAD")return protect(fault(405,"method_not_allowed"));
     if(env.ASSETS)return protect(await env.ASSETS.fetch(request));
     return protect(fault(404,"not_found"));
   }catch(e){return protect(onError(e));}
 }
};
export default worker;
