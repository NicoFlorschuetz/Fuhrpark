import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

export function testDatabase(t) {
  const dir=mkdtempSync(join(tmpdir(),'fuhrpark-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const database=join(dir,'test.sqlite');
  const python=(code,input='')=>execFileSync('python3',['-c',code,database],{input,encoding:'utf8'});
  python(`import sqlite3,sys,pathlib
db=sqlite3.connect(sys.argv[1])
for file in sorted(pathlib.Path("drizzle").glob("*.sql")):
    db.executescript(file.read_text())
db.commit()`);
  function batch(statements) {
    return JSON.parse(python(`import json,sqlite3,sys
db=sqlite3.connect(sys.argv[1])
db.setlimit(sqlite3.SQLITE_LIMIT_COMPOUND_SELECT,5)
db.row_factory=sqlite3.Row
out=[]
with db:
    for sql,args in json.load(sys.stdin):
        cursor=db.execute(sql,args)
        rows=[dict(row) for row in cursor.fetchall()]
        out.append({"results":rows,"meta":{"changes":cursor.rowcount}})
print(json.dumps(out))`,JSON.stringify(statements.map(s=>[s.sql,s.args]))));
  }
  function prepare(sql) {
    return {sql,args:[],bind(...args){this.args=args;return this},
      run(){return batch([this])[0]},first(){return this.run().results[0] ?? null},all(){return this.run()}};
  }
  return {prepare,batch};
}
