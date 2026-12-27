"""Two independent aiortc peers and local workerd. No live provider."""
import json,os,time,urllib.request as http,urllib.error
import subprocess,sys

agent,owner=os.environ['AGENT'],os.environ['OWNER']
client=http.build_opener(http.ProxyHandler({}))
base='http://127.0.0.1:'+str(int(os.environ['TESTPORT']))+'/mobile/'
def send(path,token,body,expect=200):
    req=http.Request(base+path,json.dumps(body).encode(),{
        'Content-Type':'application/json','Authorization':'Bearer '+token})
    try: res=client.open(req,timeout=5)
    except urllib.error.HTTPError as e: res=e
    assert res.status==expect,(path,body.get('op'),res.status,expect)
    return json.load(res)

device=send('pair',send('invite',owner,{})['code'],{})['secret']
def reserve():return send('voice-agent',agent,{'op':'reserve'})['id']
def phone(op,status=200):return send('voice',device,dict(op=op,id=sid),status)
def caller(op,status=200):return send('voice-agent',agent,dict(op=op,id=sid),status)
sid=reserve()
send('voice-agent',owner,{'op':'reserve'},403)
send('voice-agent',device,{'op':'reserve'},401)
send('voice',agent,{'op':'incoming'},401)
phone('offer',403)
caller('answer',403)
caller('reserve',409)
caller('end')
phone('poll',410)
caller('poll',410)
print('PASS authorization, busy, cancel')
sid=reserve()
time.sleep(15.1)
caller("poll",410)
print("PASS idle reservation expiry")

def peer(role,key):
    child=subprocess.Popen([sys.executable,'-B','voice_peer.py',os.environ['TESTPORT'],role],
        stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,
        env={k:v for k,v in os.environ.items() if k in ('PATH','HOME','PYTHONPATH')})
    child.stdin.write(key+'\n')
    child.stdin.close()
    assert child.stdout.readline().strip()=='ready'
    return child

for action in ['decline','hangup','expire','revoke']:
    a=peer('agent',agent)
    sid=phone('incoming')['id']
    assert sid
    peers=[a]
    started=time.monotonic()
    if action=='decline':
        phone('end')
    else:
        peers.append(peer('phone',device))
        for p in peers:assert p.stdout.readline().strip()=='decoded'
        print('PASS independent 440 and 880 Hz audio decoded')
        if action=='revoke':send('revoke',owner,{})
        elif action=='hangup':phone('end')
    for p in peers:
        assert p.stdout.readline().strip()=='closed'
        assert p.wait(timeout=5)==0
    caller('poll',409 if action=='revoke' else 410)
    if action=="expire":assert 29<time.monotonic()-started<45
    print('PASS',action)
