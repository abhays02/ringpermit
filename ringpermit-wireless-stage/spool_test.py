import tempfile,time
from pathlib import Path
from staging import spool
with tempfile.TemporaryDirectory() as tmp:
 base=Path(tmp)
 (base/'outgoing').mkdir()
 rid='0'*32
 grant=dict(granted=True,id=rid,until=time.time()*1000+30000)
 for item in (dict(grant,until=0),dict(grant,granted=False),dict(grant,id='1'*32)):
  try:spool(item,rid,base)
  except ValueError:continue
  raise AssertionError()
 spool(grant,rid,base)
 assert 'Data: PJSIP/rp-agent,20' in next((base/'outgoing').iterdir()).read_text()
 try:spool(grant,rid,base)
 except FileExistsError:pass
 else:raise AssertionError()
 print('PASS isolated spool only, no Asterisk or call')
