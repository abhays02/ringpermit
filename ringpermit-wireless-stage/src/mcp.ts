import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { HttpError, readJSON } from "./http";
import type { Store, RequestView } from "./store";
const outputSchema=z.object({
 id:z.string(),title:z.string(),description:z.string().optional(),state:z.enum(["pending","approved","rejected","cancelled","expired"]),
 created_at:z.string(),expires_at:z.string(),decision:z.enum(["approve","reject"]).optional(),note:z.string().optional(),resolved_at:z.string().optional()
});
const format=(r:RequestView)=>({structuredContent:{...r},content:[{type:"text" as const,text:JSON.stringify(r)}]});
async function result(fn:()=>RequestView|Promise<RequestView>){
 try{return format(await fn());}catch(e){
   return {isError:true,content:[{type:"text" as const,text:e instanceof HttpError?e.code:"storage_error"}]};
 }
}
export async function mcpRequest(req:Request, store:Store):Promise<Response>{
 if(req.method!=="POST")return new Response(null,{status:405,headers:{Allow:"POST","Cache-Control":"no-store"}});
 const parsed=await readJSON(req);
 // Batch requests would amplify a stored rate-limit tick into many calls.
 if(parsed===null||typeof parsed!=="object"||Array.isArray(parsed))throw new HttpError(400,"invalid_jsonrpc");
 const server=new McpServer({name:"RingPermit Edge",version:"0.1.0"},{capabilities:{tools:{}}});
 server.registerTool("request_approval",{
   description:"Create a pending human approval request; no real phone call. Only the separately authenticated owner can decide. Expiry is not approval.",
   inputSchema:z.object({idempotency_key:z.string().min(1).max(128),title:z.string().min(1).max(160),description:z.string().max(2048).optional(),expires_in_seconds:z.number().int().min(5).max(3600).optional()}).strict(),
   outputSchema,
 }, async({idempotency_key,...input})=>result(()=>store.create(idempotency_key,input)));
 server.registerTool("get_status",{
   description:"Read a previously created private approval request.",
   inputSchema:z.object({id:z.string().regex(/^[0-9a-f]{32}$/)}).strict(),outputSchema,
 }, async({id})=>result(()=>store.get(id)));
 server.registerTool("cancel_request",{
   description:"Cancel an unresolved request; cannot change a terminal decision.",
   inputSchema:z.object({id:z.string().regex(/^[0-9a-f]{32}$/)}).strict(),outputSchema,
 }, async({id})=>result(()=>store.cancel(id)));
 const transport=new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
 try{
   await server.connect(transport);
   // Official SDK validates and handles the Streamable HTTP JSON-RPC request.
   return await transport.handleRequest(req,{parsedBody:parsed});
 } finally {await server.close();}
}
