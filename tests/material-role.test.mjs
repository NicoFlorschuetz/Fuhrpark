import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import worker from '../dist/server/index.js';

// Exercise the deployed Worker routes against the same SQLite migrations used by D1.
test('Material reporting, role isolation and independent vehicle locks',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'fuhrpark-material-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const database=join(dir,'test.sqlite');
  const python=(code,input='')=>execFileSync('python3',['-c',code,database],{input,encoding:'utf8'});
  python(`import sqlite3,sys,pathlib
db=sqlite3.connect(sys.argv[1])
for file in sorted(pathlib.Path("drizzle").glob("*.sql")):
    db.executescript(file.read_text())
db.commit()`);
  function query(sql,args=[]) {
    return JSON.parse(python(`import json,sqlite3,sys
sql,args=json.load(sys.stdin)
db=sqlite3.connect(sys.argv[1])
db.row_factory=sqlite3.Row
cursor=db.execute(sql,args)
rows=[dict(row) for row in cursor.fetchall()]
db.commit()
print(json.dumps({"results":rows,"meta":{"changes":cursor.rowcount}}))`,JSON.stringify([sql,args])));
  }
  const DB={prepare(sql){return {args:[],bind(...args){this.args=args;return this},
    first(){return query(sql,this.args).results[0] ?? null},all(){return query(sql,this.args)},run(){return query(sql,this.args)}}}};
  const origin='https://test.invalid',admin='fleet@test.invalid',manager='material@test.invalid';
  function call(path,email,body) {
    const headers=email?{'oai-authenticated-user-id':email,'oai-authenticated-user-email':email}:{};
    if(body)Object.assign(headers,{Origin:origin,'X-CSRF-Token':'same-origin','Content-Type':'application/json'});
    return worker.fetch(new Request(origin+path,{headers,method:body?'POST':'GET',body:body && JSON.stringify(body)}),{DB,FUHRPARK_ADMIN_EMAIL:admin});
  }
  assert.equal((await call('/api/material/list',manager)).status,403);
  assert.equal((await call('/api/material-manager',admin,{email:manager})).status,200);
  assert.equal((await call('/verwaltung',manager)).headers.get('location'),'/materialverwaltung');
  assert.equal((await call('/materialverwaltung',manager)).status,200);
  assert.equal((await call('/api/bootstrap',manager)).status,403);
  assert.equal((await call('/api/material-manager',manager,{email:''})).status,403);
  const vehicleId='AK Wü 41/71/70';
  const input={requestKey:'a'.repeat(32),area:'material',vehicleId,description:'Akku lädt nicht',item:'Absaugpumpe',issue:'Defekt',assessment:'Nein',contact:'Privater Kontakt',blocked:true};
  const available=async()=>(await (await call('/api/vehicles')).json()).some(v=>v.id===vehicleId);
  assert.equal((await call('/api/defect-report',null,input)).status,201);
  assert.equal((await call('/api/defect-report',null,input)).status,200);
  const list=async()=>(await (await call('/api/material/list',manager)).json());
  const [r]=await list();
  assert.equal(r.blocked,0);assert.equal(await available(),true);
  assert.equal((await call('/api/material/list',admin)).status,403);
  assert.equal((await call('/api/defect-review',manager,{id:r.id})).status,403);
  const review={id:r.id,version:r.version,status:'In Bearbeitung',blocked:true,note:'Kein Ersatz an Bord',publicTitle:'Absaugpumpe defekt'};
  assert.equal((await call('/api/material/review',admin,review)).status,403);
  assert.equal((await call('/api/material/review',manager,review)).status,200);
  assert.equal((await call('/api/material/review',manager,review)).status,409);
  assert.equal(await available(),false);
  const known='/api/known-defects?vehicle='+encodeURIComponent(vehicleId);
  assert.deepEqual(await (await call(known)).json(),[]);
  assert.deepEqual(await (await call(known+'&bereich=material')).json(),[{id:r.id,title:review.publicTitle}]);
  assert.equal((await call('/api/defect-observation',null,{...input,reportId:r.id})).status,201);
  assert.equal((await list())[0].history.at(-1).kind,'observation');
  const otherInput={...input,requestKey:'b'.repeat(32),item:'Tragetasche',issue:'Fehlt'};
  assert.equal((await call('/api/defect-report',null,otherInput)).status,201);
  const other=(await list()).find(row=>row.item===otherInput.item);
  assert.equal(other.vehicleId,vehicleId);
  const otherReview={...review,id:other.id,version:other.version,publicTitle:'Tragetasche fehlt'};
  assert.equal((await call('/api/material/review',manager,otherReview)).status,200);
  const original=async()=>(await list()).find(row=>row.id===r.id);
  const replace={id:r.id,version:(await original()).version,action:'replacement',replacementItem:'Ersatzpumpe aus dem Lager'};
  assert.equal((await call('/api/material/review',admin,replace)).status,403);
  assert.equal((await call('/api/material/review',manager,{...replace,replacementItem:'  '})).status,400);
  assert.equal((await call('/api/material/review',manager,replace)).status,200);
  assert.equal((await call('/api/material/review',manager,replace)).status,409);
  const replaced=await original();
  assert.equal(replaced.status,'In Bearbeitung');
  assert.equal(replaced.blocked,0);
  assert.equal(replaced.publicTitle,review.publicTitle);
  assert.equal(replaced.history.at(-1).kind,'replacement');
  assert.equal(replaced.history.at(-1).note,replace.replacementItem);
  assert.equal(await available(),false);
  const releaseOther={...otherReview,version:otherReview.version+1,status:'Behoben',blocked:false,note:'Tasche wieder da'};
  assert.equal((await call('/api/material/review',manager,releaseOther)).status,200);
  assert.equal(await available(),true);
  assert.deepEqual(await (await call(known+'&bereich=material')).json(),[{id:r.id,title:review.publicTitle}]);
  query("UPDATE vehicles SET workshop=1 WHERE id=?",[vehicleId]);
  const finish={...review,status:'Behoben',blocked:false,note:'Reparatur abgeschlossen',version:replaced.version};
  assert.equal((await call('/api/material/review',manager,finish)).status,200);
  assert.equal(await available(),false);
  query("UPDATE vehicles SET workshop=0 WHERE id=?",[vehicleId]);
  assert.equal(await available(),true);
  assert.deepEqual(await (await call(known+'&bereich=material')).json(),[]);
  assert.equal((await call('/api/material/review',manager,{...replace,version:(await original()).version})).status,409);
  assert.equal((await call('/api/material-manager',admin,{email:''})).status,200);
  assert.equal((await call('/api/material/list',manager)).status,403);
});
