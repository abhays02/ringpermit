import sys,subprocess,hashlib,zipfile,pathlib
apk=pathlib.Path(sys.argv[1])
assert hashlib.sha256(apk.read_bytes()).hexdigest()in {'150c2d5678554996e1e7343329f12692737d53c8da83f0edc887135d838c1593','76165d63c7f5785db1ca544c6f504c6e6b99e5fd159a8095b53c1f5a8b8dafc2'}
cert=subprocess.check_output([sys.argv[2],'verify','--print-certs',apk],text=True)
assert 'aa62605efb355c0ecfd6240e308f0a4269a6ffeeac66dad0d5a7369adfe31d96' in cert
with zipfile.ZipFile(apk) as z:
 dex=b''.join(z.read(f) for f in z.namelist() if f.endswith('.dex'))
 for s in ['https://ringpermit-private-stage[.][a-z0-9-]+[.]workers[.]dev','/mobile','/pair','/requests','/decision','/push','/unlink']:
  assert s.encode()+b'\0' in dex,s
print('PASS pinned signed APK and DEX contract strings')
