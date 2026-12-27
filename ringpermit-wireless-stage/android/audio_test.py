"""Run the exact packaged page in Chromium with a fake microphone only."""
from playwright.sync_api import sync_playwright

with sync_playwright() as api:
    browser = api.chromium.launch(executable_path='/usr/bin/chromium',
        args=['--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required',
              '--disable-background-networking'])
    page = browser.new_page()
    origin = 'https://audio.invalid/'
    page.route('**/*', lambda r: r.fulfill(path='src/main/assets/audio.html',
        content_type='text/html') if r.request.url == origin else r.abort())
    page.context.grant_permissions(['microphone'], origin=origin)
    for action in ['stop()', 'tracks[0].dispatchEvent(new Event("ended"))','peers[1].close()']:
        page.goto(origin)
        page.wait_for_function("""async () => peers.length===2 && !player.paused &&
            (await Promise.all(peers.map(async p=>Array.from((await p.getStats()).values())
              .some(r=>r.type==='inbound-rtp' && r.totalAudioEnergy>0 && r.packetsReceived>5)))).every(Boolean)""",
            timeout=12000)
        page.evaluate(action)
        page.wait_for_function("() => ended && tracks.every(t=>t.readyState==='ended') && peers.every(p=>p.signalingState==='closed')",timeout=6000)
        print('PASS decoded synthetic audio both ways and teardown',action)
    page.goto(origin)
    page.wait_for_function("() => peers.length===2 && !ended")
    page.wait_for_function("() => ended && tracks.every(t=>t.readyState==='ended')",timeout=35000)
    print("PASS session expired and released tracks")
    page.context.clear_permissions()
    page.context.new_cdp_session(page).send("Browser.setPermission", {"permission":{"name":"microphone"},"setting":"denied","origin":origin})
    page.goto(origin)
    page.wait_for_function("() => ended && peers.length===0",timeout=5000)
    print("PASS no peer on microphone denial")
    browser.close()
