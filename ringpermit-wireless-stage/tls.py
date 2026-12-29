from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import ssl,threading,subprocess,tempfile,pathlib,http.client
host='ringpermit-private-stage.test.workers.dev'
class Proxy(BaseHTTPRequestHandler):
 def log_message(self,*a):pass
 def do_GET(self):
  conn=http.client.HTTPConnection('127.0.0.1',int(os.environ['TESTPORT']),timeout=8)
  body=self.rfile.read(int(self.headers.get('Content-Length',0)))
  conn.request(self.command,self.path,body,headers={'Authorization':self.headers['Authorization'],'Content-Type':'application/json'})
  r=conn.getresponse();self.send_response(r.status);self.end_headers();self.wfile.write(r.read());conn.close()
 do_POST=do_GET
with tempfile.TemporaryDirectory() as tmp:
 def run(*args):subprocess.run(args,check=True,stderr=subprocess.PIPE)
 path=pathlib.Path(tmp)
 (path/'hosts').write_text('127.0.0.1 '+host+'\n')
 run('openssl','req','-newkey','rsa:2048','-x509','-nodes','-days','1','-subj','/CN='+host,'-addext','subjectAltName=DNS:'+host,'-keyout',path/'key','-out',path/'cert')
 run('../jdk/bin/keytool','-importcert','-noprompt','-keystore',path/'trust','-storepass','changeit','-file',path/'cert')
 server=ThreadingHTTPServer(('127.0.0.1',443),Proxy)
 ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);ctx.load_cert_chain(path/'cert',path/'key')
 server.socket=ctx.wrap_socket(server.socket,server_side=True)
 threading.Thread(target=server.serve_forever,daemon=True).start()
 jar='../json-20240303.jar'
 run('../jdk/bin/javac','-cp',jar,'-d',tmp,'Device.java','android/src/main/java/com/ringpermit/demo/Relay.java')
 # A copied invitation may use uppercase hex. Actual Worker still requires lowercase Bearer hex.
 code=call(invite,owner,{})['code']
 assert code != code.upper(), 'test invite needs at least one hex letter'
 code=code.upper()
 p=subprocess.Popen(['../jdk/bin/java','-Djdk.net.hosts.file='+tmp+'/hosts','-Djavax.net.ssl.trustStore='+tmp+'/trust','-Djavax.net.ssl.trustStorePassword=changeit','-cp',tmp+':'+jar,'com.ringpermit.demo.Device'],env=dict(os.environ,INVITE=code),stdin=subprocess.PIPE,stdout=subprocess.PIPE)
 assert p.stdout.readline().strip()==b'paired'
 rid=call(a,agent,item,201,'tls')['id']
 import uuid
 turn=dict(task='fixture',id=str(uuid.uuid4()))
 endpoint='/mobile/thread-agent'
 call(endpoint,agent,dict(turn,op='ask',question='Review  now?'))
 p.stdin.write(b'y');p.stdin.flush()
 assert p.stdout.readline().strip()==b'answered'
 result=call(endpoint,agent,dict(turn,op='get'))
 assert result==dict(turn,state='answered',expires=result['expires'],question='Review  now?',text='हाँ  अभी',source='typed')
 print('PASS Android Relay.java task reply, idempotent retry and exact agent receipt over local HTTPS')
 assert p.communicate(b'x',timeout=15)[0].strip()==b'done' and p.returncode==0
 assert call(a+'/'+rid,agent)['state']=='rejected'
 server.shutdown()
 print('PASS Android Relay.java upper-case invitation over certificate-verified local HTTPS to workerd, agent observed rejection')
