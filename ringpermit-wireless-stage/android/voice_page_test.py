"""Exercise the packaged JS boundary with fake input and denied signaling."""
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path='/usr/bin/chromium',
        args=['--use-fake-device-for-media-stream','--disable-background-networking'])
    for agent in (True, False):
        page=browser.new_page()
        origin='https://audio.invalid/'
        page.route('**/*', lambda r: r.fulfill(path='src/main/assets/voice.html',
            content_type='text/html') if r.request.url==origin else r.abort())
        page.context.grant_permissions(['microphone'],origin=origin)
        if agent:
            page.add_init_script("""window.agentSignal=async op=>op==='poll'?{}:null""")
        else:
            page.add_init_script("""window.Phone={exchange:()=> 'null'}""")
        page.goto(origin)
        page.wait_for_function('()=>ended',timeout=15000)
        if agent:
            assert page.evaluate("()=>stream.getTracks().every(t=>t.readyState==='ended')")
        else:
            assert page.evaluate("()=>!stream && !pc")
        page.close()
    browser.close()
    print('PASS agent signaling failure releases microphone and stale device call never opens it')
