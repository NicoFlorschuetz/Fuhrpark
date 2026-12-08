import base64, hashlib, importlib.util, io, json, tempfile, time, unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlparse
spec = importlib.util.spec_from_file_location('fuhrpark', Path(__file__).with_name('server.py'))
s = importlib.util.module_from_spec(spec)
spec.loader.exec_module(s)

def booking(**kw):
    return dict(id='test1',vehicle=s.VEHICLES[0],purpose='Test',name='Testperson',email='test@example.org',location='Würzburg',start='2026-11-26T08:00',end='2026-11-26T18:00',notes='',admin='',status='Freigegeben',**kw)

class Tests(unittest.TestCase):
    def test_timezone(self):
        self.assertTrue(s.moment('2026-11-26T08:00').isoformat().endswith('+01:00'))
        self.assertTrue(s.moment('2026-07-26T08:00').isoformat().endswith('+02:00'))
        with self.assertRaises(ValueError): s.moment('2026-03-29T02:30')
    def test_local_conflicts(self):
        a=booking();b=booking();self.assertTrue(s.collision(a,b))
        b['start']=a['end'];b['end']='2026-11-26T19:00';self.assertFalse(s.collision(a,b))
        b=booking();b['vehicle']=s.VEHICLES[1];self.assertFalse(s.collision(a,b))
    def test_invalid_range(self):
        r=booking();r['end']=r['start']
        with self.assertRaises(ValueError):s.validate(r)
    def test_insert_and_retry_same_id(self):
        ids=[]
        def api(path='', data=None, method='GET'):
            if method=='GET':return {'items':[]}
            if method=='PATCH':
                with HTTPError('',404,'missing',None,io.BytesIO()) as error:raise error
            if method=='POST':ids.append(data['id']);return {'htmlLink':'https://calendar.google.com/'}
        with patch.object(s,'api',api):
            a=booking();s.sync(a);s.sync(a)
        self.assertEqual(ids[0],ids[1]);self.assertEqual(a['syncState'],'synced')
    def test_patch(self):
        with patch.object(s,'api',side_effect=[{'items':[]},{'htmlLink':'link'}]) as api:
            r=booking(googleEventId='old');s.sync(r)
            self.assertEqual(api.call_args.args[2],'PATCH')
    def test_cancel_only_managed(self):
        with patch.object(s,'api',return_value={}) as api:
            r=booking();r['status']='Storniert';s.sync(r);api.assert_not_called()
            r=booking(googleEventId='id');r['status']='Storniert';s.sync(r)
            self.assertEqual(api.call_args.kwargs['method'],'DELETE')
            self.assertNotIn('googleEventId',r)
    def test_external_conflict(self):
        with patch.object(s,'api',return_value={'items':[{'id':'other','summary':s.VEHICLES[0]+' Dienst'}]}):
            with self.assertRaises(ValueError):s.sync(booking())
    def test_private_save(self):
        with tempfile.TemporaryDirectory() as d,patch.object(s,'PRIVATE',Path(d)):
            s.store('test.json',{'test':1});self.assertEqual(s.load('test.json'),{'test':1})
            self.assertEqual((Path(d)/'test.json').stat().st_mode & 0o777,0o600)

class MemorySocket:
    """Exercise the real HTTP handlers without opening a listening socket."""
    def __init__(self, request):
        self.request = io.BytesIO(request)
        self.response = bytearray()
    def makefile(self, *_):return self.request
    def sendall(self, data):self.response.extend(data)

class GoogleFlowTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        for name, value in [('PRIVATE', Path(self.directory.name)), ('STATES', {}), ('CALENDAR_CHECK', {'status':'unchecked','checkedAt':None,'message':'Ungeprüft'})]:
            patcher = patch.object(s, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def http(self, method, path, body=None, csrf=True, host='localhost:8765', origin=None):
        payload = json.dumps(body).encode() if body is not None else b''
        headers = [f'{method} {path} HTTP/1.0', 'Host: '+host, 'Origin: '+(origin or s.ORIGIN), 'Content-Type: application/json', 'Content-Length: '+str(len(payload))]
        if csrf:headers.append('X-CSRF-Token: '+s.CSRF)
        sock = MemorySocket(('\r\n'.join(headers)+'\r\n\r\n').encode()+payload)
        s.Handler(sock, ('127.0.0.1', 12345), None)
        head, raw = bytes(sock.response).split(b'\r\n\r\n', 1)
        return int(head.split()[1]), head.decode(), raw

    def client(self):
        s.store('client.json', {'client_id':'test.apps.googleusercontent.com','client_secret':'never-return-this'})

    def oauth_state(self):
        s.STATES['valid'] = {'expires':time.time()+600,'verifier':'pkce-secret'}

    def test_connect_pkce_and_fixed_calendar(self):
        self.client()
        status, _, raw = self.http('POST', '/api/connect', {})
        self.assertEqual(status, 200)
        params = parse_qs(urlparse(json.loads(raw)['url']).query)
        self.assertEqual(params['redirect_uri'], [s.REDIRECT])
        self.assertEqual(params['scope'], [s.SCOPE])
        self.assertEqual(params['login_hint'], [s.CALENDAR])
        saved = s.STATES[params['state'][0]]
        challenge = base64.urlsafe_b64encode(hashlib.sha256(saved['verifier'].encode()).digest()).decode().rstrip('=')
        self.assertEqual(params['code_challenge'], [challenge])
        self.assertNotIn(b'never-return-this', raw)

    def test_callback_saves_tokens_checks_calendar_and_redirects(self):
        self.client();self.oauth_state()
        tokens = {'access_token':'access-secret','refresh_token':'refresh-secret','expires_in':3600,'scope':s.SCOPE}
        with patch.object(s, 'form_post', return_value=tokens) as exchange, patch.object(s, 'api', return_value={'accessRole':'owner'}):
            status, headers, _ = self.http('GET','/oauth/callback?state=valid&code=test-code')
        self.assertEqual(status, 303)
        self.assertIn('Location: /#settings', headers)
        self.assertEqual(exchange.call_args.args[1]['code_verifier'], 'pkce-secret')
        self.assertEqual(s.load('tokens.json')['refresh_token'], 'refresh-secret')
        self.assertEqual(s.public_state()['calendarCheck']['status'], 'ok')
        self.assertNotIn('valid', s.STATES)
        state = json.dumps(s.public_state())
        for secret in ['access-secret','refresh-secret','never-return-this','pkce-secret']:
            self.assertNotIn(secret, state)

    def test_invalid_expired_and_replayed_callback_never_exchanges_code(self):
        s.STATES['expired'] = {'expires':time.time()-1,'verifier':'x'}
        with patch.object(s,'form_post') as exchange:
            for state in ['invalid','expired','expired']:
                status, headers, raw = self.http('GET','/oauth/callback?state='+state+'&code=secret')
                self.assertEqual(status, 400)
                self.assertIn('text/html', headers)
                self.assertNotIn(b'code=secret', raw)
            exchange.assert_not_called()

    def test_denied_or_missing_scope_preserves_existing_connection(self):
        self.client()
        original = {'access_token':'old','refresh_token':'old-refresh'}
        s.store('tokens.json', original)
        self.oauth_state()
        with patch.object(s,'form_post') as exchange:
            self.assertEqual(self.http('GET','/oauth/callback?state=valid&error=access_denied')[0],400)
            exchange.assert_not_called()
        self.oauth_state()
        with patch.object(s,'form_post',return_value={'access_token':'new','refresh_token':'new-refresh','scope':'https://www.googleapis.com/auth/calendar.readonly'}):
            self.assertEqual(self.http('GET','/oauth/callback?state=valid&code=test')[0],400)
        self.assertEqual(s.load('tokens.json'), original)

    def test_calendar_check_handles_roles_and_failures_without_writing(self):
        for role in ['owner','writer','writerWithoutPrivateAccess','reader','freeBusyReader','none','']:
            with self.subTest(role=role), patch.object(s,'api',return_value={'accessRole':role}) as api:
                status, _, raw = self.http('POST','/api/calendar/check',{})
                self.assertEqual(status,200)
                expected = 'ok' if role in ('owner','writer','writerWithoutPrivateAccess') else 'error'
                self.assertEqual(json.loads(raw)['calendarCheck']['status'],expected)
                api.assert_called_once_with('?maxResults=1&fields=accessRole')
        with HTTPError('',403,'forbidden',None,io.BytesIO()) as error:
            with patch.object(s,'api',side_effect=error):
                self.assertEqual(s.check_calendar()['status'],'error')
        self.assertIn('Google verweigert Zugriff',s.CALENDAR_CHECK['message'])

    def test_refresh_retains_refresh_token(self):
        self.client()
        s.store('tokens.json',{'access_token':'expired','refresh_token':'keep-me','expires_at':0})
        with patch.object(s,'form_post',return_value={'access_token':'fresh','expires_in':3600}):
            self.assertEqual(s.token(),'fresh')
        self.assertEqual(s.load('tokens.json')['refresh_token'],'keep-me')

    def test_authorization_survives_failed_calendar_check(self):
        self.client();self.oauth_state()
        tokens = {'access_token':'valid','refresh_token':'valid-refresh','scope':s.SCOPE}
        with patch.object(s,'form_post',return_value=tokens), patch.object(s,'api',side_effect=ValueError('Kalenderzugriff fehlt')):
            self.assertEqual(self.http('GET','/oauth/callback?state=valid&code=test')[0],303)
        self.assertTrue(s.public_state()['connected'])
        self.assertEqual(s.public_state()['calendarCheck']['status'],'error')

    def test_mac_name_and_origin_must_match(self):
        self.assertEqual(self.http('GET','/api/bootstrap',host=s.MAC_HOST)[0],200)
        self.assertEqual(self.http('POST','/api/requests',booking(),host=s.MAC_HOST,origin=s.MAC_ORIGIN)[0],200)
        self.assertEqual(self.http('POST','/api/requests',booking(),host=s.MAC_HOST)[0],400)

    def test_http_guards_and_private_files(self):
        with patch.object(s,'api') as api:
            self.assertEqual(self.http('POST','/api/calendar/check',{},csrf=False)[0],400)
            self.assertEqual(self.http('GET','/api/bootstrap',host='evil.example')[0],400)
            api.assert_not_called()
        self.assertEqual(self.http('GET','/.private/tokens.json')[0],404)

    def test_request_approval_edit_and_cancellation(self):
        status, _, raw = self.http('POST','/api/requests',booking())
        self.assertEqual(status,200)
        request = json.loads(raw)['requests'][0]
        self.assertEqual(request['status'],'Offen')
        path = '/api/requests/'+request['id']
        request['status']='Freigegeben'
        with patch.object(s,'api',side_effect=[{'items':[]},{'htmlLink':'https://calendar.google.com/'}]):
            status, _, raw = self.http('POST',path,request)
        request = json.loads(raw)['requests'][0]
        self.assertEqual(request['syncState'],'synced')
        request['purpose']='Geänderter Dienst'
        with patch.object(s,'api',side_effect=[{'items':[]},{'htmlLink':'https://calendar.google.com/'}]) as api:
            self.http('POST',path,request)
            self.assertIn('Geänderter Dienst',api.call_args.args[1]['summary'])
        request['status']='Storniert'
        with patch.object(s,'api',return_value={}) as api:
            status, _, raw = self.http('POST',path,request)
            self.assertEqual(api.call_args.kwargs['method'],'DELETE')
        self.assertEqual(json.loads(raw)['requests'][0]['syncState'],'none')

    def test_failed_sync_is_persisted_and_retry_uses_same_event(self):
        _, _, raw = self.http('POST','/api/requests',booking())
        request = json.loads(raw)['requests'][0]
        path = '/api/requests/'+request['id']
        request['status']='Freigegeben'
        with patch.object(s,'api',side_effect=TimeoutError()):
            _, _, raw = self.http('POST',path,request)
        saved = json.loads(raw)['requests'][0]
        self.assertEqual(saved['syncState'],'pending')
        self.assertEqual(s.load('requests.json')[0]['syncState'],'pending')
        with patch.object(s,'api',side_effect=[{'items':[]},{'htmlLink':'https://calendar.google.com/'}]) as api:
            _, _, raw = self.http('POST',path,request)
        saved = json.loads(raw)['requests'][0]
        self.assertEqual(saved['syncState'],'synced')
        expected = hashlib.sha256(('juh-fuhrpark:'+request['id']).encode()).hexdigest()
        self.assertEqual(api.call_args.args[0],'/'+expected)

if __name__=='__main__':unittest.main()
