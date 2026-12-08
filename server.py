#!/usr/bin/env python3
"""Local-only prototype. No public hosting or authentication provided."""
import base64, hashlib, html, json, os, secrets, time, urllib.parse, urllib.request, urllib.error
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
from pathlib import Path
from http.server import HTTPServer, BaseHTTPRequestHandler
ROOT = Path(__file__).resolve().parent
PRIVATE = ROOT / '.private'
PRIVATE.mkdir(mode=0o700, exist_ok=True)
os.chmod(PRIVATE, 0o700)
CALENDAR = 'juh.fuhrpark@gmail.com'
ORIGIN = 'http://localhost:8765'
MAC_HOST = 'fuhrpark.test:8765'
MAC_ORIGIN = 'http://' + MAC_HOST
REDIRECT = ORIGIN + '/oauth/callback'
SCOPE = 'https://www.googleapis.com/auth/calendar.events'
CSRF = secrets.token_urlsafe(32)
STATES = {}
CALENDAR_CHECK = {'status': 'unchecked', 'checkedAt': None, 'message': 'Kalenderzugriff noch nicht geprüft.'}
VEHICLES = ['AK Wü 41/71/70', 'AK Wü 41/72/1', 'AK Wü 41/19/1']

def load(name, default=None):
    p = PRIVATE / name
    return json.loads(p.read_text()) if p.exists() else default

def store(name, value):
    p = PRIVATE / name
    temp = p.with_suffix('.tmp')
    fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as f:
        json.dump(value, f, ensure_ascii=False)
    temp.replace(p)

def request_json(url, data=None, method=None, headers=None):
    h = dict(headers or {})
    body = None
    if data is not None:
        body = json.dumps(data).encode()
        h['Content-Type'] = 'application/json'
    with urllib.request.urlopen(urllib.request.Request(url, body, h, method=method), timeout=20) as r:
        raw = r.read()
        return json.loads(raw) if raw else {}

def form_post(url, data):
    body = urllib.parse.urlencode(data).encode()
    with urllib.request.urlopen(urllib.request.Request(url, body, {'Content-Type': 'application/x-www-form-urlencoded'}), timeout=20) as r:
        return json.load(r)

def credentials():
    c = load('client.json', {})
    if not c.get('client_id') or not c.get('client_secret'):
        raise ValueError('Zuerst die OAuth-Client-JSON aus Google Cloud unter Kalender & Infos importieren.')
    return c

def token():
    t = load('tokens.json', {})
    if not t:
        raise ValueError('Bitte zuerst Google Kalender verbinden.')
    if t.get('expires_at', 0) < time.time() + 60:
        c = credentials()
        if not t.get('refresh_token'):
            raise ValueError('Bitte Google erneut verbinden.')
        new = form_post('https://oauth2.googleapis.com/token', {'client_id': c['client_id'], 'client_secret': c['client_secret'], 'refresh_token': t['refresh_token'], 'grant_type': 'refresh_token'})
        t.update(new)
        t['expires_at'] = time.time() + new.get('expires_in', 3600)
        store('tokens.json', t)
    return t['access_token']

def api(path='', data=None, method='GET'):
    url = 'https://www.googleapis.com/calendar/v3/calendars/' + urllib.parse.quote(CALENDAR, safe='') + '/events' + path
    return request_json(url, data, method, {'Authorization': 'Bearer ' + token()})

def check_calendar():
    """Check access without creating a test event or returning calendar contents."""
    try:
        result = api('?maxResults=1&fields=accessRole')
        role = result.get('accessRole', '')
        if role not in ('writer', 'writerWithoutPrivateAccess', 'owner'):
            raise ValueError('Das verbundene Konto hat kein Schreibrecht für ' + CALENDAR + '. Bitte das Kalenderkonto verwenden oder Schreibrecht erteilen.')
        CALENDAR_CHECK.update(status='ok', checkedAt=time.time(), message='Kalender erreichbar und Schreibrecht bestätigt.')
    except Exception as e:
        CALENDAR_CHECK.update(status='error', checkedAt=time.time(), message=friendly(e))
    return dict(CALENDAR_CHECK)

def moment(s):
    d = datetime.fromisoformat(s)
    if d.tzinfo is None:
        d = d.replace(tzinfo=ZoneInfo('Europe/Berlin'))
        if d.astimezone(timezone.utc).astimezone(ZoneInfo('Europe/Berlin')).replace(tzinfo=None) != datetime.fromisoformat(s):
            raise ValueError('Diese Uhrzeit existiert wegen der Zeitumstellung nicht.')
    return d

def validate(obj):
    result = {}
    for key, limit in [('vehicle', 100), ('purpose', 150), ('name', 100), ('email', 200), ('location', 200), ('start', 40), ('end', 40), ('notes', 2000), ('admin', 2000)]:
        value = obj.get(key, '')
        if not isinstance(value, str) or len(value) > limit:
            raise ValueError('Ungültiges Feld: ' + key)
        result[key] = value.strip()
    if result['vehicle'] not in VEHICLES or not all(result[x] for x in ['purpose', 'name', 'start', 'end', 'email']):
        raise ValueError('Bitte alle Pflichtfelder ausfüllen.')
    if '@' not in result['email'] or moment(result['end']) <= moment(result['start']):
        raise ValueError('E-Mail oder Zeitraum ungültig.')
    return result

def collision(a, b):
    return a['vehicle'] == b['vehicle'] and moment(a['start']) < moment(b['end']) and moment(a['end']) > moment(b['start'])

def external_conflicts(r, eid):
    params = {'timeMin': moment(r['start']).isoformat(), 'timeMax': moment(r['end']).isoformat(), 'singleEvents': 'true', 'maxResults': '2500'}
    while True:
        page = api('?' + urllib.parse.urlencode(params))
        for e in page.get('items', []):
            if e.get('id') == eid or e.get('status') == 'cancelled' or e.get('transparency') == 'transparent':
                continue
            vehicle = e.get('extendedProperties', {}).get('private', {}).get('vehicle')
            if vehicle == r['vehicle'] or r['vehicle'] in e.get('summary', ''):
                raise ValueError('Im Google Kalender besteht bereits eine Belegung für dieses Fahrzeug.')
        if not page.get('nextPageToken'):
            return
        params['pageToken'] = page['nextPageToken']

def sync(r):
    # Deterministic Google IDs prevent duplicate events after a retry / server crash.
    eid = hashlib.sha256(('juh-fuhrpark:' + r['id']).encode()).hexdigest()
    if r['status'] == 'Freigegeben':
        external_conflicts(r, eid)
        payload = {'summary': r['vehicle'] + ' · ' + r['purpose'], 'location': r['location'], 'description': 'Anfrage von ' + r['name'] + '\n' + r['notes'], 'start': {'dateTime': moment(r['start']).isoformat(), 'timeZone': 'Europe/Berlin'}, 'end': {'dateTime': moment(r['end']).isoformat(), 'timeZone': 'Europe/Berlin'}, 'extendedProperties': {'private': {'vehicle': r['vehicle'], 'fuhrparkRequest': r['id']}}}
        try:
            event = api('/' + eid, payload, 'PATCH')
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
            try:
                event = api('', dict(payload, id=eid), 'POST')
            except urllib.error.HTTPError as insert_error:
                if insert_error.code != 409:
                    raise
                event = api('/' + eid, payload, 'PATCH')
        r['googleEventId'] = eid
        r['googleUrl'] = event.get('htmlLink', '')
    elif r.get('googleEventId') or r.get('syncState') == 'pending':
        try:
            api('/' + eid, method='DELETE')
        except urllib.error.HTTPError as e:
            if e.code not in (404, 410):
                raise
        r.pop('googleEventId', None)
        r.pop('googleUrl', None)
    r['syncState'] = 'synced' if r['status'] == 'Freigegeben' else 'none'
    r['syncError'] = ''

def public_state():
    c = load('client.json', {})
    return {'requests': load('requests.json', []), 'csrf': CSRF, 'calendar': CALENDAR, 'configured': bool(c.get('client_id')), 'connected': bool(load('tokens.json')), 'calendarCheck': dict(CALENDAR_CHECK), 'redirect': REDIRECT}

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass  # Avoid logging authorization codes or personal data.

    def send(self, status, value, mime='application/json; charset=utf-8'):
        body = value if isinstance(value, bytes) else json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('X-Frame-Options', 'DENY')
        self.end_headers()
        self.wfile.write(body)

    def guard(self, write=False):
        host = self.headers.get('Host')
        if host not in ('localhost:8765', MAC_HOST):
            raise ValueError('Bitte http://localhost:8765 verwenden.')
        if write and (self.headers.get('Origin') != 'http://' + host or not secrets.compare_digest(self.headers.get('X-CSRF-Token', ''), CSRF)):
            raise ValueError('Ungültige Sitzung. Seite neu laden.')

    def do_GET(self):
        try:
            self.guard()
            path = urllib.parse.urlparse(self.path)
            if path.path == '/':
                return self.send(200, (ROOT / 'index.html').read_bytes(), 'text/html; charset=utf-8')
            if path.path == '/api/bootstrap':
                return self.send(200, public_state())
            if path.path == '/oauth/callback':
                q = urllib.parse.parse_qs(path.query)
                state = q.get('state', [''])[0]
                saved = STATES.pop(state, None)
                if not saved or saved['expires'] < time.time():
                    raise ValueError('Die Google-Anmeldung ist abgelaufen. Bitte neu verbinden.')
                if 'error' in q:
                    raise ValueError('Google-Zugriff wurde nicht erteilt.')
                if not q.get('code', [''])[0]:
                    raise ValueError('Google hat keinen Anmeldecode übermittelt. Bitte erneut verbinden.')
                c = credentials()
                t = form_post('https://oauth2.googleapis.com/token', {'client_id': c['client_id'], 'client_secret': c['client_secret'], 'code': q.get('code', [''])[0], 'grant_type': 'authorization_code', 'redirect_uri': REDIRECT, 'code_verifier': saved['verifier']})
                if not t.get('refresh_token'):
                    raise ValueError('Kein dauerhafter Zugriff erhalten. Bitte erneut verbinden.')
                if not t.get('access_token'):
                    raise ValueError('Kein Google-Zugriffstoken erhalten. Bitte erneut verbinden.')
                granted = set(t.get('scope', SCOPE).split())
                if not granted.intersection({SCOPE, 'https://www.googleapis.com/auth/calendar'}):
                    raise ValueError('Die Berechtigung zum Bearbeiten von Kalenderterminen fehlt. Bitte erneut verbinden und den Kalenderzugriff erlauben.')
                t['expires_at'] = time.time() + t.get('expires_in', 3600)
                store('tokens.json', t)
                check_calendar()
                self.send_response(303)
                self.send_header('Location', (MAC_ORIGIN if saved.get('from_mac_name') else '') + '/#settings')
                self.send_header('Cache-Control', 'no-store')
                self.send_header('Referrer-Policy', 'no-referrer')
                self.send_header('Content-Length', '0')
                self.end_headers()
                return
            return self.send(404, {'error': 'Nicht gefunden'})
        except Exception as e:
            if urllib.parse.urlparse(self.path).path == '/oauth/callback':
                page = '<!doctype html><html lang="de"><meta charset="utf-8"><title>Google-Verbindung</title><h1>Google-Verbindung nicht abgeschlossen</h1><p>' + html.escape(friendly(e)) + '</p><p><a href="/#settings">Zurück zu Kalender &amp; Infos</a></p></html>'
                return self.send(400, page.encode(), 'text/html; charset=utf-8')
            self.send(400, {'error': friendly(e)})

    def do_POST(self):
        try:
            self.guard(True)
            n = int(self.headers.get('Content-Length', '0'))
            if n > 100_000:
                raise ValueError('Datei zu groß.')
            if n < 0:
                raise ValueError('Ungültige Anfragegröße.')
            obj = json.loads(self.rfile.read(n) or b'{}')
            if not isinstance(obj, dict):
                raise ValueError('Bitte ein JSON-Objekt übermitteln.')
            if self.path == '/api/calendar/check':
                check_calendar()
                return self.send(200, public_state())
            if self.path == '/api/config':
                c = obj.get('web', {})
                if not c.get('client_id', '').endswith('.apps.googleusercontent.com') or not c.get('client_secret'):
                    raise ValueError('Bitte einen OAuth-Client vom Typ Webanwendung importieren.')
                if REDIRECT not in c.get('redirect_uris', []):
                    raise ValueError('Im Google-Client fehlt die Weiterleitungs-URI: ' + REDIRECT)
                if load('tokens.json'):
                    raise ValueError('Es besteht bereits eine Verbindung. Konfiguration nicht überschrieben.')
                store('client.json', {'client_id': c['client_id'], 'client_secret': c['client_secret']})
                return self.send(200, public_state())
            if self.path == '/api/connect':
                c = credentials()
                for key in list(STATES):
                    if STATES[key]['expires'] < time.time():
                        STATES.pop(key)
                state = secrets.token_urlsafe(32)
                verifier = secrets.token_urlsafe(64)
                STATES[state] = {'verifier': verifier, 'expires': time.time() + 600, 'from_mac_name': self.headers.get('Host') == MAC_HOST}
                challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
                params = {'client_id': c['client_id'], 'redirect_uri': REDIRECT, 'response_type': 'code', 'scope': SCOPE, 'access_type': 'offline', 'prompt': 'consent', 'state': state, 'code_challenge': challenge, 'code_challenge_method': 'S256', 'login_hint': CALENDAR}
                return self.send(200, {'url': 'https://accounts.google.com/o/oauth2/v2/auth?' + urllib.parse.urlencode(params)})
            rows = load('requests.json', [])
            if self.path == '/api/requests':
                r = validate(obj)
                r.update(id=secrets.token_hex(16), status='Offen', syncState='none')
                rows.insert(0, r)
                store('requests.json', rows)
                return self.send(200, public_state())
            if self.path.startswith('/api/requests/'):
                rid = self.path.split('/')[-1]
                old = next((r for r in rows if r['id'] == rid), None)
                if not old:
                    raise ValueError('Anfrage nicht gefunden.')
                r = dict(old, **validate(obj))
                status = obj.get('status', old['status'])
                if status not in ['Offen', 'Freigegeben', 'Abgelehnt', 'Storniert']:
                    raise ValueError('Ungültiger Status.')
                r['status'] = status
                if status == 'Freigegeben' and any(x['id'] != rid and (x['status'] == 'Freigegeben' or x.get('syncState') == 'pending') and collision(r, x) for x in rows):
                    raise ValueError('Fahrzeug bereits reserviert oder Kalenderabgleich noch ausstehend.')
                requires_sync = status == 'Freigegeben' or old.get('googleEventId') or old.get('syncState') == 'pending'
                if requires_sync:
                    # Save pending intent before the external write; retry is safe after a crash.
                    r['syncState'] = 'pending'
                rows = [r if x['id'] == rid else x for x in rows]
                store('requests.json', rows)
                if requires_sync:
                    try:
                        sync(r)
                    except Exception as e:
                        r['syncError'] = friendly(e)
                store('requests.json', rows)
                return self.send(200, public_state())
            return self.send(404, {'error': 'Nicht gefunden'})
        except Exception as e:
            self.send(400, {'error': friendly(e)})

def friendly(e):
    if isinstance(e, urllib.error.HTTPError):
        return {401: 'Google-Anmeldung abgelaufen. Bitte erneut verbinden.', 403: 'Google verweigert Zugriff. Calendar-API und Kalender-Schreibrecht prüfen.', 404: 'Google Kalender oder Termin nicht gefunden.'}.get(e.code, 'Google-Anfrage fehlgeschlagen (HTTP %s). Erneut versuchen.' % e.code)
    if isinstance(e, (TimeoutError, urllib.error.URLError)):
        return 'Google nicht erreichbar. Änderung vorgemerkt; bitte erneut speichern.'
    return str(e) if isinstance(e, ValueError) else 'Vorgang fehlgeschlagen. Bitte erneut versuchen.'

def main():
    import sys
    try:
        server = HTTPServer(('127.0.0.1', 8765), Handler)
    except PermissionError:
        print('Start blockiert: Diese Ausführungsumgebung erlaubt keinen lokalen Server.\n'
              'Bitte Start.command direkt im Finder auf deinem Mac öffnen.\n'
              'Ein anderer Port behebt diese Berechtigungssperre nicht.', file=sys.stderr)
        return 1
    except OSError as e:
        if e.errno == 48 or e.errno == 98:
            print('Port 8765 ist bereits belegt. Prüfe, ob der Fuhrpark bereits läuft: ' + ORIGIN,
                  file=sys.stderr)
        else:
            print('Server konnte nicht gestartet werden: ' + str(e), file=sys.stderr)
        return 1
    address = ORIGIN
    import socket
    try:
        addresses = {item[4][0] for item in socket.getaddrinfo('fuhrpark.test', 8765, type=socket.SOCK_STREAM)}
        if addresses == {'127.0.0.1'}:
            address = MAC_ORIGIN
    except socket.gaierror:
        pass
    print('Fuhrpark auf diesem Mac: ' + address + '\nZum Beenden Strg+C drücken.', flush=True)
    if '--open' in sys.argv:
        import webbrowser
        webbrowser.open(address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nFuhrpark beendet.')
    finally:
        server.server_close()
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
