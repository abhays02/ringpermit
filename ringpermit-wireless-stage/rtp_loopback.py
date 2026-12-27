"""Transport diagnostic only. No microphone, RTP gateway, Asterisk, SIP or Android."""
import socket, struct, subprocess
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing

def endpoint():
    s=socket.socket(socket.AF_INET,socket.SOCK_DGRAM)
    s.bind(('127.0.0.1',0))
    s.settimeout(2)
    return s

def loop(src,dst,value,expected,ssrc):
    # 20ms of 8 kHz PCMU, distinct synthetic levels on each leg
    def codec(samples,source,target):
        return subprocess.check_output(['ffmpeg','-loglevel','error','-f',source,'-ar','8000','-ac','1','-i','pipe:0','-f',target,'pipe:1'],input=samples)
    block=codec(struct.pack('<160h',*([value]*160)),'s16le','mulaw')
    received=[]
    for seq in range(20):
        src.sendto(struct.pack('!BBHII',128,0,seq,160*seq,ssrc)+block,dst.getsockname())
        frame,addr=src.recvfrom(2048)
        assert addr==dst.getsockname() and len(frame)==172
        assert struct.unpack('!BBHII',frame[:12])==(128,0,seq,160*seq,3-ssrc)
        received.append(frame[12:])
    pcm=codec(b''.join(received),'mulaw','s16le')
    assert all(abs(x-expected)<100 for x in struct.unpack('<3200h',pcm))

with closing(endpoint()) as a,closing(endpoint()) as b,ThreadPoolExecutor(2) as pool:
    first=pool.submit(loop,a,b,1000,-2000,1)
    second=pool.submit(loop,b,a,-2000,1000,2)
    first.result()
    second.result()
    print('PASS loopback RTP PCMU in both directions, no SIP or device')
