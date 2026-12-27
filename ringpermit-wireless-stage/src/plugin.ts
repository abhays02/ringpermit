import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {WebStandardStreamableHTTPServerTransport} from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {importJWK,jwtVerify} from "jose";
import {z} from "zod";
import {fault,readJSON,response,type Env} from "./http";
import type {Mobile} from "./mobile";

export const resource="/plugin/mcp";
export const discovery="/.well-known/oauth-protected-resource"+resource;
const scope="ringpermit.notify";
const origin=z.string().refine(s=>{const u=new URL(s);return u.protocol==="https:"&&u.origin===s});
const schema=z.strictObject({
 origin,issuer:origin,subject:z.string().min(1),client:z.string().min(1),
 publicKey:z.strictObject({kty:z.literal("EC"),crv:z.literal("P-256"),x:z.string(),y:z.string()})
});

export async function plugin(req:Request,env:Env,mobile:Mobile){
 if(!env.PLUGIN_OAUTH)return fault(404,"not_found");
 const cfg=schema.parse(JSON.parse(env.PLUGIN_OAUTH));
 const url=new URL(req.url);
 if(url.origin!==cfg.origin||url.search||req.headers.has("Origin"))return fault(403,"forbidden");
 const audience=cfg.origin+resource;
 if(url.pathname===discovery&&req.method==="GET")
  return response({resource:audience,authorization_servers:[cfg.issuer],scopes_supported:[scope],bearer_methods_supported:["header"]});
 if(url.pathname!==resource||req.method!=="POST")return fault(405,"method_not_allowed");
 const challenge='Bearer resource_metadata="'+cfg.origin+discovery+'", scope="'+scope+'"';
 const token=req.headers.get("Authorization")?.match(/^Bearer ([\w.-]{1,4096})$/)?.[1];
 let iat:number,exp:number;
 try{
  if(!token)throw new Error();
  const {payload:p}=await jwtVerify(token,await importJWK(cfg.publicKey,"ES256"),{
   algorithms:["ES256"],issuer:cfg.issuer,audience,subject:cfg.subject,typ:"at+jwt",
   requiredClaims:["iat","exp"],maxTokenAge:300
  });
  iat=p.iat!;exp=p.exp!;
  if(p.aud!==audience||p.client_id!==cfg.client||!Number.isSafeInteger(iat)||!Number.isSafeInteger(exp)
     ||exp<=iat||exp-iat>300||p.cnf!==undefined)throw new Error();
  if(p.scope!==scope)return response({error:"insufficient_scope"},403,{"WWW-Authenticate":challenge});
 }catch{return response({error:"invalid_token"},401,{"WWW-Authenticate":challenge});}
 const parsed=await readJSON(req);
 if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))return fault(400,"invalid_jsonrpc");
 const server=new McpServer({name:"RingPermit",version:"1.0.0"});
 server.registerTool("notify_completion",{
  description:"Send a two-minute task completion acknowledgement request to the enrolled owner. Use the same UUID for retries. No call or proof of delivery.",
  inputSchema:z.strictObject({idempotency_key:z.uuid()}),
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:true},
  _meta:{securitySchemes:[{type:"oauth2",scopes:[scope]}]}
 },async({idempotency_key})=>{
  let text="send_failed_or_limited";
  try{text=await mobile.completion(idempotency_key.toLowerCase(),iat,exp);}catch{}
  return {isError:text!=="provider_accepted",content:[{type:"text",text}]};
 });
 const transport=new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
 try{
  await server.connect(transport);
  return await transport.handleRequest(req,{parsedBody:parsed});
 }finally{await server.close();}
}
