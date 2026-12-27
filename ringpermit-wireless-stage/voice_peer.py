"""Local media test participant. Only loopback ICE and a synthetic source."""
import asyncio,math,sys,json
from array import array
from unittest.mock import patch
from urllib import request,error
from aiortc import AudioStreamTrack,RTCPeerConnection,RTCConfiguration,RTCSessionDescription
import voice_agent

port,role=sys.argv[1:]
token=input()
agent=role=='agent'
client=request.build_opener(request.ProxyHandler({}))
def signal(body):
    url='http://127.0.0.1:'+str(int(port))+'/mobile/voice'+('-agent' if agent else '')
    req=request.Request(url,json.dumps(body).encode(),{'Content-Type':'application/json','Authorization':'Bearer '+token})
    with client.open(req,timeout=3) as r:return json.load(r)

class Tone(AudioStreamTrack):
    async def recv(self):
        f=await super().recv()
        hz=440 if agent else 880
        f.planes[0].update(array('h',(int(8000*math.sin(2*math.pi*hz*(i+f.pts)/f.sample_rate))
                                     for i in range(f.samples))).tobytes())
        return f

async def main():
    if agent:
        def local(origin,key,path,body):
            assert origin==voice_agent.ORIGIN and key==token and path=='/mobile/voice-agent'
            return signal(body)
        voice_agent.api=local
        exchange=voice_agent.reserve_voice(token)
    else:
        sid=signal({'op':'incoming'})['id']
        assert sid
        def exchange(op,sdp=None):
            return signal(dict(op=op,id=sid,**({'sdp':sdp} if sdp else {})))
    pc=RTCPeerConnection(RTCConfiguration(iceServers=[]))
    source=Tone()
    pc.addTrack(source)
    try:
        if not agent:
            await pc.setRemoteDescription(RTCSessionDescription(exchange('poll')['sdp'],'offer'))
        await pc.setLocalDescription(await (pc.createOffer() if agent else pc.createAnswer()))
        op=pc.localDescription.type
        sdp=pc.localDescription.sdp
        assert '127.0.0.1' in sdp
        result=exchange(op,sdp)
        if agent:assert result["alert"]=="sender_missing"
        exchange(op,sdp)
        try:exchange(op,sdp+'a=x-conflict:1\r\n')
        except (RuntimeError,error.HTTPError):pass
        else:raise AssertionError('changed duplicate accepted')
        print('ready',flush=True)
        if agent:
            while True:
                data=exchange('poll')
                if data.get('sdp'):break
                await asyncio.sleep(.25)
            await pc.setRemoteDescription(RTCSessionDescription(data['sdp'],'answer'))
        track=pc.getReceivers()[0].track
        samples=[]
        for _ in range(24):
            f=await asyncio.wait_for(track.recv(),4)
            samples.extend(array('h',bytes(f.planes[0]))[:f.samples*2:2])
        # Check the opposite source frequency, not just packets or silence.
        samples=samples[4800:]
        crossings=sum(a<0<=b for a,b in zip(samples,samples[1:]))
        assert max(samples)>500 and abs(crossings*f.sample_rate/len(samples)-(880 if agent else 440))<40
        print('decoded',flush=True)
        while True:
            try:exchange('poll')
            except (RuntimeError,error.HTTPError):break
            await asyncio.sleep(1.5)
    except (RuntimeError,error.HTTPError):
        if not agent:raise
    finally:
        source.stop()
        await pc.close()
        assert source.readyState=='ended' and pc.connectionState=='closed'
        print('closed',flush=True)

with patch('aioice.ice.get_host_addresses',return_value=['127.0.0.1']):
    asyncio.run(asyncio.wait_for(main(),50))
