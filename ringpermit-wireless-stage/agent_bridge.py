"""Trusted host adapter. Only expose the bound submit function and receipt to an agent."""
import re
from staging import api, sip

ORIGIN = 'https://ringpermit-private-stage.shuklaabhay075.workers.dev'
REQUESTS = '/api/v1/requests'


def scoped_agent(identity, token, *, allow_callback=False):
    """Identity and permissions must come from the host's verified session."""
    if not re.fullmatch('[a-zA-Z0-9_-]{1,32}', identity):
        raise ValueError('Invalid identity')

    def request(path, body=None, key=None):
        try:
            return api(ORIGIN, token, path, body, key)
        except SystemExit as error:
            raise RuntimeError('Stage request failed') from error

    def submit(job, title, *, callback=False):
        if callback and not allow_callback:
            raise PermissionError('Callback consent unavailable')
        if not re.fullmatch('[a-zA-Z0-9_-]{1,48}', job):
            raise ValueError('Invalid job')
        if not isinstance(title, str) or not title.strip() or len(title)>120 or not title.isprintable():
            raise ValueError('Invalid title')
        label = f'[{identity}] {title}'
        body = {'title': sip if callback else label, 'expires_in_seconds': 60}
        if callback:
            body['description'] = label
        rid = request(REQUESTS, body, f'{len(identity)}-{identity}-{job}')['id']
        if not re.fullmatch('[0-9a-f]{32}', rid):
            raise ValueError('Invalid receipt')

        def receipt():
            return request(f'{REQUESTS}/{rid}')['state']
        receipt.id = rid
        return receipt
    return submit
