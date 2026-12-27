"""One voice reservation per trusted host authorization. Never expose the bearer."""
from agent_bridge import ORIGIN
from staging import api

def reserve_voice(agent_token):
    def post(body):
        try:
            return api(ORIGIN,agent_token,'/mobile/voice-agent',body)
        except (SystemExit,OSError,ValueError):
            raise RuntimeError('voice signaling unavailable') from None
    sid=post({'op':'reserve'})['id']
    closed=False
    def exchange(op,sdp=''):
        nonlocal closed
        if closed or op not in ('offer','poll','end'):
            raise ValueError('invalid session operation')
        if op=='end':
            closed=True
        return post(dict(op=op,id=sid,**({'sdp':sdp} if op=='offer' else {})))
    return exchange
