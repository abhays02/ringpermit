import { HttpError, sha256, object } from "./http";
import type { Role } from "./http";
const MAX_RECORDS=1000;
const RATE=120;
const enc=new TextEncoder();
export type ReqState="pending"|"approved"|"rejected"|"cancelled"|"expired";
type Row={
  id:string; title:string; description:string; state:ReqState;
  created_at:number; expires_at:number; decision:string|null; note:string|null; resolved_at:number|null;
};
type StoredRow=Row & { key_digest:string; input_digest:string };
export type RequestView={
 id:string; title:string; description?:string; state:ReqState; created_at:string; expires_at:string;
 decision?:"approve"|"reject"; note?:string; resolved_at?:string;
};
const validString=(v:unknown,max:number):v is string=>typeof v==="string" && enc.encode(v).length<=max && !/[\uD800-\uDFFF]/u.test(v.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g,""));
const stamp=(n:number)=>new Date(n).toISOString();
const view=(r:Row):RequestView=>({
 id:r.id,title:r.title, ...(r.description?{description:r.description}:{}),state:r.state,created_at:stamp(r.created_at),expires_at:stamp(r.expires_at),
 ...(r.decision?{decision:r.decision as "approve"|"reject"}:{}),...(r.note?{note:r.note}:{}),...(r.resolved_at!==null?{resolved_at:stamp(r.resolved_at)}:{})
});

export class Store {
  private readonly sql:SqlStorage;
  constructor(private readonly storage:DurableObjectStorage){
    this.sql=storage.sql;
    storage.transactionSync(()=>{
      this.sql.exec(`CREATE TABLE IF NOT EXISTS requests(
        id TEXT PRIMARY KEY, key_digest TEXT UNIQUE NOT NULL, input_digest TEXT NOT NULL,
        title TEXT NOT NULL, description TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending','approved','rejected','cancelled','expired')),
        created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, decision TEXT, note TEXT, resolved_at INTEGER
      )`);
      this.sql.exec("CREATE INDEX IF NOT EXISTS requests_expiry ON requests(state,expires_at)");
      this.sql.exec("CREATE INDEX IF NOT EXISTS requests_created ON requests(created_at DESC,id)");
      this.sql.exec("CREATE TABLE IF NOT EXISTS rate_limits(role TEXT PRIMARY KEY, window INTEGER NOT NULL, count INTEGER NOT NULL)");
    });
  }
  rate(role:Role):void {
    const window=Math.floor(Date.now()/60000);
    this.storage.transactionSync(()=>{
      const existing=this.sql.exec<{window:number,count:number}>("SELECT window,count FROM rate_limits WHERE role=?",role).toArray()[0];
      if(existing && existing.window>=window && existing.count>=RATE)throw new HttpError(429,"rate_limited");
      const count=existing&&existing.window>=window?existing.count+1:1;
      this.sql.exec("INSERT INTO rate_limits(role,window,count) VALUES (?,?,?) ON CONFLICT(role) DO UPDATE SET window=excluded.window,count=excluded.count",role,Math.max(window,existing?.window??window),count);
    });
  }
  // Expiration is explicit on access, never approval. The guarded writes and
  // SELECT occur within one synchronous SQLite transaction, not across await.
  private expire(now:number): void {
    this.sql.exec("UPDATE requests SET state='expired',resolved_at=? WHERE state='pending' AND expires_at<=?",now,now);
  }
  private require(id:string):Row {
    const r=this.sql.exec<Row>("SELECT id,title,description,state,created_at,expires_at,decision,note,resolved_at FROM requests WHERE id=?",id).toArray()[0];
    if(!r)throw new HttpError(404,"not_found");
    return r;
  }
  onCreated?: (r:RequestView)=>void;
  async create(key:unknown,input:unknown,plugin?:{beforeInsert:()=>void}):Promise<RequestView>{
    if(typeof key!=="string"||!key||enc.encode(key).length>128||/[\r\n]/.test(key))throw new HttpError(400,"invalid_input");
    const m=object(input,["title","description","expires_in_seconds"]);
    if(typeof m.title!=="string" || (m.description!==undefined&&typeof m.description!=="string"))throw new HttpError(400,"invalid_input");
    const title=m.title.trim(),description=(m.description as string|undefined??"").trim();
    const seconds=m.expires_in_seconds===undefined||m.expires_in_seconds===0?120:m.expires_in_seconds;
    if(!title||!validString(title,160)||!validString(description,2048)||typeof seconds!=="number"||!Number.isInteger(seconds)||seconds<5||seconds>3600)
      throw new HttpError(400,"invalid_input");
    const [kd,digest]=await Promise.all([sha256((plugin?"plugin\0":"agent\0")+key),sha256(JSON.stringify({title,description,expires_in_seconds:seconds}))]);
    let fresh=false;
    const result=this.storage.transactionSync(()=>{
      const now=Date.now();this.expire(now);
      const prior=this.sql.exec<StoredRow>("SELECT * FROM requests WHERE key_digest=?",kd).toArray()[0];
      if(prior){
        if(prior.input_digest!==digest)throw new HttpError(409,"conflict");
        return view(prior);
      }
      const n=this.sql.exec<{n:number}>("SELECT COUNT(*) AS n FROM requests").one().n;
      if(n>=MAX_RECORDS)throw new HttpError(507,"capacity");
      plugin?.beforeInsert();
      const id=crypto.randomUUID().replaceAll("-","");
      this.sql.exec("INSERT INTO requests(id,key_digest,input_digest,title,description,state,created_at,expires_at) VALUES(?,?,?,?,?,'pending',?,?)",id,kd,digest,title,description,now,now+seconds*1000);
      fresh=true; return view(this.require(id));
    });
    if(fresh&&!plugin)this.onCreated?.(result);
    return result;
  }
  get(id:string):RequestView{
    if(!/^[0-9a-f]{32}$/.test(id))throw new HttpError(400,"invalid_input");
    return this.storage.transactionSync(()=>{this.expire(Date.now());return view(this.require(id));});
  }
  list(limit:number,offset:number):RequestView[]{
    if(!Number.isInteger(limit)||limit<1||limit>100||!Number.isInteger(offset)||offset<0||offset>MAX_RECORDS)throw new HttpError(400,"invalid_input");
    return this.storage.transactionSync(()=>{this.expire(Date.now());return this.sql.exec<Row>("SELECT id,title,description,state,created_at,expires_at,decision,note,resolved_at FROM requests ORDER BY created_at DESC,id LIMIT ? OFFSET ?",limit,offset).toArray().map(view);});
  }
  decide(id:string,input:unknown):RequestView{
    const m=object(input,["decision","note"]);
    if(m.decision!=="approve"&&m.decision!=="reject"||m.note!==undefined&&!validString(m.note,512))throw new HttpError(400,"invalid_input");
    return this.transition(id,m.decision==="approve"?"approved":"rejected",m.decision,m.note as string|undefined??null);
  }
  cancel(id:string):RequestView {return this.transition(id,"cancelled",null,null);}
  private transition(id:string,state:"approved"|"rejected"|"cancelled",decision:string|null,note:string|null):RequestView {
    if(!/^[0-9a-f]{32}$/.test(id))throw new HttpError(400,"invalid_input");
    // Preserve an expired transition even on rejection of a later decision.
    // Return status after transaction; throwing inside would roll expiration back.
    const final=this.storage.transactionSync(()=>{
      const now=Date.now();this.expire(now);
      const old=this.require(id);
      if(old.state!=="pending")return null;
      this.sql.exec("UPDATE requests SET state=?,decision=?,note=?,resolved_at=? WHERE id=? AND state='pending' AND expires_at>?",state,decision,note,now,id,now);
      return view(this.require(id));
    });
    if(final===null)throw new HttpError(409,"conflict");
    if(final.state!==state)throw new HttpError(409,"conflict");
    return final;
  }
}
