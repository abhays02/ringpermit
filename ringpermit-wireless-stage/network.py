import json,os,time,urllib.request as u,urllib.error,concurrent.futures as c
client=u.build_opener(u.ProxyHandler({}))
agent,owner=os.environ['AGENT'],os.environ['OWNER']
def call(path,t,body=None,want=200,key='one'):
 r=u.Request('http://127.0.0.1:'+os.environ['TESTPORT']+''+path,None if body is None else json.dumps(body).encode(),{'Content-Type':'application/json','Authorization':'Bearer '+t,'Idempotency-Key':key})
 try: result=client.open(r,timeout=10)
 except urllib.error.HTTPError as e:result=e
 assert result.code==want,(path,result.code,want)
 return json.load(result)
invite='/mobile/invite'
call(invite,agent,{},403)
old=call(invite,owner,{})["code"]
code=call(invite,owner,{})['code']
call("/mobile/pair",old,{},401)
call("/pair",code,{},405)
d=call('/mobile/pair',code,{})['secret']
call(invite,owner,{},409)
call('/mobile/pair',code,{},401)
m='/mobile/requests'
a='/api/v1/requests'
call(m,agent,None,401)
call(a,d,None,401)
call('/mobile/push',d,{'fcm':'synthetic'*12})
assert not call('/mobile/status',owner)['sender']
item={'title':'Synthetic only','expires_in_seconds':30}
rid=call(a,agent,item,201)['id']
assert call(a,agent,item,201)['id']==rid
assert call(m,d)[0]['id']==rid
path=m+'/'+rid+'/decision'
call(path,agent,{'decision':'approve'},401)
def race(choice):
 try: return call(path,d,{'decision':choice})['state']
 except AssertionError as e:
  assert e.args[0][1]==409
  return 'conflict'
with c.ThreadPoolExecutor(2) as pool: results=list(pool.map(race,['approve','reject']))
assert results.count('conflict')==1 and call(a+'/'+rid,agent)['state'] in results
call(path,d,{'decision':'approve'},409)
short=call(a,agent,dict(item,expires_in_seconds=5),201,'two')['id']
time.sleep(5.2)
call(m+'/'+short+'/decision',d,{'decision':'approve'},409)
assert call(a+'/'+short,agent)['state']=='expired'
sip=call(a,agent,dict(title="SIP callback: ring rp-phone and bridge to rp-agent"),201,"sip")["id"]
claim=lambda status:call("/mobile/claim",agent,{"id":sip},status)
claim(409)
call(m+"/"+sip+"/decision",d,{"decision":"approve"})
assert claim(200)["granted"]
claim(409)
exec(open("bridge_test.py").read())
call('/mobile/revoke',owner,{})
call(m,d,None,401)
print('PASS socket: pairing, role boundaries, push registration without send, replay, concurrency, agent receipt, expiry, revoke')
exec(open("tls.py").read())
