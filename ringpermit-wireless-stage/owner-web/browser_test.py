"""Offline Chromium checks. Firebase popup is a fixture in the second pass only."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlsplit

origin = "https://ringpermit-owner.shuklaabhay075.workers.dev"
fixture = """
const initializeApp=x=>x, initializeAuth=()=>({}), inMemoryPersistence={}, browserPopupRedirectResolver={};
class GoogleAuthProvider { setCustomParameters(){} }
async function signInWithPopup(auth){
 auth.currentUser={email:'owner@example.invalid',getIdToken:async()=>'synthetic'};
 return {user:auth.currentUser};
}
async function signOut(auth){auth.currentUser=null}
"""
headers_static=dict(line.strip().split(": ",1) for line in Path("_headers").read_text().splitlines() if ": " in line)
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path="/usr/bin/chromium",args=["--disable-background-networking"])
    for simulated in (False,True):
        page = browser.new_page(service_workers="block")
        requests, unexpected = [], []
        def route(r):
            url = urlsplit(r.request.url)
            if url.hostname in ("ringpermit-owner.shuklaabhay075.workers.dev","other.invalid"):
                if url.path == "/config.json":
                    if Path("dist/config.json").exists():
                        return r.fulfill(path="dist/config.json")
                    return r.fulfill(json={"origin":origin,"apiKey":"synthetic","appId":"synthetic"})
                if simulated and url.path == "/owner.js":
                    return r.fulfill(content_type="application/javascript",body=fixture+"\n".join(Path("owner.js").read_text().splitlines()[2:]))
                if url.path in ["/","/owner.js","/owner.css"]:
                    return r.fulfill(headers=headers_static,path="dist/"+(url.path[1:] or "index.html"))
            if simulated and url.path == "/human/device":
                headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,content-type,x-ringpermit-confirm","Access-Control-Allow-Methods":"POST"}
                if r.request.method=="OPTIONS":
                    return r.fulfill(status=204,headers=headers)
                requests.append((r.request.post_data_json,r.request.headers.get("authorization")))
                return r.fulfill(headers=headers,json={"code":"a"*64,"expires_in":300})
            unexpected.append(url.hostname)
            r.abort()
        page.route("**/*",route)
        page.goto("https://other.invalid/")
        page.wait_for_selector("#status:not(:empty)")
        assert page.is_disabled("#signin") and not requests
        page.goto(origin+"?unexpected")
        page.wait_for_selector("#status:not(:empty)")
        assert page.is_disabled("#signin") and not requests
        page.goto(origin)
        page.wait_for_selector("#signin:enabled",timeout=5000)
        assert not requests and not unexpected and page.is_hidden("#controls")
        if simulated:
            page.click("#signin")
            page.once("dialog",lambda d:d.dismiss())
            page.click("[data-action=invite]")
            assert not requests
            page.once("dialog",lambda d:d.accept())
            page.click("[data-action=invite]")
            page.wait_for_selector("#clear:visible",timeout=5000)
            assert requests==[({"action":"invite","confirmed":True},"Bearer synthetic")]
            assert page.is_hidden("#controls") and page.text_content("#code")=="a"*64
            page.click("#clear")
            assert page.text_content("#code")=="" and not unexpected
        page.close()
    browser.close()
print("PASS bundled SDK idle, simulated sign-in, cancel, confirm, hide and sign-out")
