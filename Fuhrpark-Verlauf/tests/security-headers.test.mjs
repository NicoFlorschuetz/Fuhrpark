import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import worker from '../dist/server/index.js';
import {testDatabase} from './sqlite-db.mjs';

test('HTML pages carry a hash- and nonce-based CSP and contain no inline event handlers',async t=>{
  const DB=testDatabase(t),origin='https://csp.invalid',admin='admin@csp.invalid';
  const env={DB,FUHRPARK_ADMIN_EMAIL:admin,FUHRPARK_CSP_ENFORCE:'1'};
  const get=(path,asAdmin=true)=>worker.fetch(new Request(origin+path,{headers:asAdmin?{'oai-authenticated-user-id':'admin','oai-authenticated-user-email':admin}:{}}),env);
  const vehicle=DB.prepare('SELECT id FROM fleet_assets LIMIT 1').first().id;
  const pages=['/','/login','/datenschutz','/impressum','/support','/anfrage','/maengelmeldung','/verwaltung','/verwaltung/buchen','/ios/verwaltung',
    '/verwaltung/meldekarte?fahrzeug='+encodeURIComponent(vehicle)];
  for (const path of pages) {
    const response=await get(path,path.includes('verwaltung'));
    assert.equal(response.status,200,path);
    const csp=response.headers.get('Content-Security-Policy'),html=await response.text();
    assert.match(csp,/script-src 'self'/,path);
    assert.match(csp,/'nonce-[A-Za-z0-9+/]{22}=='/,path);
    assert.match(csp,/'strict-dynamic'/,path);
    assert.match(csp,/object-src 'none'/,path);
    assert.doesNotMatch(csp,/unsafe-inline'[^;]*;?\s*$|script-src[^;]*unsafe-inline/,path);
    for (const [,attributes='',body] of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
      if (/\ssrc=/.test(attributes)) continue;
      const hash="'sha256-"+createHash('sha256').update(body).digest('base64')+"'";
      assert.ok(csp.includes(hash),path+': inline script hash missing');
    }
    const tags=html.replace(/<script(\s[^>]*)?>[\s\S]*?<\/script>/gi,'').match(/<[a-z][^>]*>/gi)||[];
    assert.deepEqual(tags.filter(tag=>/\son[a-z]+\s*=/i.test(tag)),[],path+': inline event handler');
  }
  const nonces=new Set();
  for (let i=0;i<3;i++) nonces.add((await get('/anfrage',false)).headers.get('Content-Security-Policy').match(/'nonce-([^']+)'/)[1]);
  assert.equal(nonces.size,3,'every response gets a fresh nonce');
  const reportOnly=await worker.fetch(new Request(origin+'/anfrage'),{...env,FUHRPARK_CSP_ENFORCE:undefined});
  assert.equal(reportOnly.headers.get('Content-Security-Policy'),null,'without the switch nothing is blocked');
  assert.match(reportOnly.headers.get('Content-Security-Policy-Report-Only'),/script-src/);
  const api=await get('/api/defect-vehicles',false);
  assert.equal(api.headers.get('Content-Security-Policy'),null,'JSON responses stay unchanged');
});
