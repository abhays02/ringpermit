from agent_bridge import scoped_agent
import os
from unittest.mock import patch
import urllib.request as url
def local_open(req,timeout):
    assert req.host=="ringpermit-private-stage.shuklaabhay075.workers.dev"
    assert req.selector.startswith("/api/v1/requests")
    dest="http://127.0.0.1:"+os.environ["TESTPORT"]+req.selector
    return url.build_opener(url.ProxyHandler({})).open(url.Request(dest,req.data,req.headers),timeout=timeout)
with patch('staging.client.open',local_open):
    submit=scoped_agent('assistant',os.environ['AGENT'],allow_callback=False)
    receipt=submit('job-1','Review fixture')
    assert receipt()== 'pending'
    assert submit('job-1','Review fixture').id==receipt.id
    assert scoped_agent('other',os.environ['AGENT'])('job-1','Review fixture').id!=receipt.id
    try: submit('job-2','Review fixture',callback=True)
    except PermissionError: pass
    else: raise AssertionError()
    call(m+"/"+receipt.id+"/decision",d,{"decision":"reject"})
    assert receipt()=="rejected"
    print('PASS scoped agent create and receipt')
    authorized=scoped_agent('voice',os.environ['AGENT'],allow_callback=True)
    callback=authorized('job-3','Synthetic audio',callback=True)
    claim_path='/mobile/claim'
    payload={'id':callback.id}
    call(claim_path,agent,payload,409)
    call(m+'/'+callback.id+'/decision',d,{'decision':'approve'})
    assert callback()=='approved'
    grant=call(claim_path,agent,payload)
    call(claim_path,agent,payload,409)
    from staging import spool
    from tempfile import TemporaryDirectory
    from pathlib import Path
    with TemporaryDirectory() as temp:
        base=Path(temp)
        (base/'outgoing').mkdir()
        spool(grant,callback.id,base)
        assert 'PJSIP/rp-agent' in next((base/'outgoing').iterdir()).read_text()
    print('PASS agent through mobile consent to single synthetic spool')
