"""Single-tenant private staging operator. Never uses a public production route."""
import argparse, json, os, re, secrets, tempfile, time, urllib.request, pathlib, sys
from urllib.error import HTTPError
from pathlib import Path
root=Path.home()/'.ringpermit-private-stage'
sip='SIP callback: ring rp-phone and bridge to rp-agent'
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args):return None
client=urllib.request.build_opener(NoRedirect())
def api(host,token,path,payload=None,key=None):
 if not re.fullmatch(r'https://ringpermit-private-stage\.[a-z0-9-]+\.workers\.dev',host):raise SystemExit('Check staging origin, no trailing slash.')
 headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'}
 if key:headers['Idempotency-Key']=key
 req=urllib.request.Request(host+path,None if payload is None else json.dumps(payload).encode(),headers)
 try:
  with client.open(req,timeout=10) as r:return json.load(r)
 except HTTPError as e:raise SystemExit('Staging returned HTTP '+str(e.code))
def spool(grant,rid,base=Path('/var/spool/asterisk')):
 if grant.get('granted') is not True or grant.get('id')!=rid or not re.fullmatch('[0-9a-f]{32}',rid) or grant['until']<=time.time()*1000:raise ValueError('Invalid or expired grant')
 # Link the complete file atomically. No user-controlled endpoint or dialplan.
 with tempfile.NamedTemporaryFile(dir=base,mode='w') as f:
  f.write('Channel: PJSIP/rp-phone\nMaxRetries: 0\nWaitTime: 20\nApplication: Dial\nData: PJSIP/rp-agent,20\n')
  f.flush();os.fsync(f.fileno())
  os.link(f.name,base/'outgoing'/('rp-'+rid+'.call'))
def main():
 os.umask(0o077)
 p=argparse.ArgumentParser()
 p.add_argument('command',choices=['init','invite','status','revoke','test','sip'])
 p.add_argument('host',nargs='?')
 args=p.parse_args()
 path=root/'secrets.json'
 if args.command=='init':
  root.mkdir(mode=0o700,exist_ok=True)
  with path.open('x') as f:json.dump({'RINGPERMIT_'+role+'_TOKEN':secrets.token_hex(32) for role in ['OWNER','AGENT']},f)
  print('Created private secret file outside checkout.');return
 cfg=json.loads(path.read_text())
 def owner(op):return api(args.host,cfg['RINGPERMIT_OWNER_TOKEN'],'/mobile/'+op,None if op=='status' else {})
 if args.command=='invite':
  if not sys.stdout.isatty():raise SystemExit('Use a private terminal.')
  print('One-time invitation (5 minutes):',owner('invite')['code']);return
 if args.command in ['status','revoke']:print(owner(args.command));return
 if not owner('status')['paired']:raise SystemExit('Pair first.')
 live=args.command=='sip'
 if live and input('Type CALL to request a real private SIP bridge after phone approval: ')!='CALL':return
 def agent(path,data=None,key=None):return api(args.host,cfg['RINGPERMIT_AGENT_TOKEN'],path,data,key)
 route='/api/v1/requests'
 row=agent(route,{'title':sip if live else 'Review staging test?', 'description':'Real internal SIP call after approval' if live else 'Only the decision is returned. No action runs.', 'expires_in_seconds':120},secrets.token_hex(24))
 rid=row['id']
 if not re.fullmatch('[0-9a-f]{32}',rid):raise SystemExit('Invalid request ID')
 deadline=time.monotonic()+120
 while time.monotonic()<deadline:
  time.sleep(2)
  row=agent(route+'/'+rid)
  if row['id']!=rid:raise SystemExit('Mismatched receipt')
  if row['state']=='pending':continue
  print('Agent receipt:',row['state'],rid)
  if live and row['state']=='approved' and row['title']==sip:
   spool(agent('/mobile/claim',{'id':rid}),rid)
   print('Submitted to local Asterisk. Check its call log for outcome.')
  return
 raise SystemExit('Timed out. No action.')
if __name__=='__main__':main()
