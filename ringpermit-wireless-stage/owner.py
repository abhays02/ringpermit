"""Private terminal only. Run after independent deployment verification."""
import getpass,re,sys
from staging import api

def issue(host,owner,request=api):
    for path in ['/healthz','/readyz']:
        if request(host,'',path).get('status')!='ok':raise SystemExit('Not ready')
    status=request(host,owner,'/mobile/status')
    if status.get('paired') is not False:raise SystemExit('Check current pairing first')
    invite=request(host,owner,'/mobile/invite',{})
    if invite.get('expires_in')!=300 or not re.fullmatch('[a-f0-9]{64}',invite.get('code','')):
        raise SystemExit('Unexpected contract')
    return invite['code']

if __name__=='__main__':
    if not (sys.stdin.isatty() and sys.stdout.isatty() and sys.stderr.isatty()):
        raise SystemExit('Private interactive terminal required')
    host=input('Confirmed personal stage origin from deployment record: ')
    if not re.fullmatch(r'https://ringpermit-private-stage\.[a-z0-9-]+\.workers\.dev',host):
        raise SystemExit('Wrong origin')
    if input('Independent deployment and ownership verified? Type VERIFIED: ')!='VERIFIED':sys.exit(1)
    print('Enter on your own device within five minutes:',issue(host,getpass.getpass('Stage owner bearer: ')))
