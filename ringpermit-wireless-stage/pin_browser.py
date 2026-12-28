"""Route all Chromium requests into a private Miniflare instance via pipes."""
import json, subprocess, uuid
from playwright.sync_api import sync_playwright
host="https://ringpermit-private-stage.shuklaabhay075.workers.dev"
bridge="""
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {createInterface} from 'node:readline';
let mf;
for await(const line of createInterface({input:process.stdin})){
 const d=JSON.parse(line);
 if(!mf){
  const cfg=convertV4MiniflareOptions({name:'browser',host:'127.0.0.1',modules:true,
   scriptPath:'.test-dist/index.mjs',compatibilityDate:'2025-10-01',
   durableObjects:{RELAY:{className:'RingPermitStore',useSQLite:true}},
   bindings:{RINGPERMIT_OWNER_TOKEN:crypto.randomUUID(),RINGPERMIT_AGENT_TOKEN:crypto.randomUUID(),PAIRING_ACCESS:line},
   outboundService:()=>{throw Error('offline')}});
  cfg.telemetry={enabled:false};mf=new Miniflare(cfg);continue;
 }
 const r=await mf.dispatchFetch(d.url,d.init);
 console.log(JSON.stringify({status:r.status,headers:Object.fromEntries(r.headers),body:await r.text()}));
}
await mf.dispose();
"""
with subprocess.Popen(["node","--input-type=module","-e",bridge],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True) as proc:
    import time
    pin=str(uuid.uuid4())
    def write(data):
        print(json.dumps(data),file=proc.stdin,flush=True)
    write(dict(id="fixture",pin=pin,expires=int(time.time())+600))
    def route(r):
        q=r.request
        assert q.url in [host+s for s in ("/owner","/owner.js","/owner/invite")]
        write(dict(url=q.url,init=dict(method=q.method,headers=q.headers,body=q.post_data)))
        r.fulfill(**json.loads(proc.stdout.readline()))
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path="/usr/bin/chromium",args=["--disable-background-networking"])
        page=browser.new_page(service_workers="block")
        page.route("**/*",route)
        page.goto(host+"/owner")
        page.fill("#user","fixture")
        page.fill("#pass",pin)
        page.click("#issue")
        page.wait_for_selector("#hide:visible",timeout=8000)
        assert len(page.text_content("#result"))==64 and not page.input_value("#pass")
        assert page.evaluate("!localStorage.length && !sessionStorage.length")
        page.click("#hide")
        assert not page.text_content("#result")
        browser.close()
    proc.stdin.close()
    assert proc.wait(timeout=15)==0
print("PASS browser through local Worker, fields cleared, no browser storage")
