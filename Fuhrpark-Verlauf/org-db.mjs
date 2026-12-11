// Eigene Datenbank je Organisation: ein Durable Object mit SQLite-Speicher. Der Worker spricht es über
// eine Hülle an, die sich wie eine D1-Bindung verhält (prepare/bind/first/all/run und batch). So läuft
// die vorhandene Fachlogik unverändert gegen D1 (Würzburg, Demo) und gegen Durable Objects (neue
// Organisationen). Beim ersten Zugriff spielt das Objekt alle Migrationen aus drizzle/ ein.
import {migrations} from './generated/migrations.mjs';

// Zerlegt eine Migrationsdatei in einzelne Anweisungen. Trigger enthalten Semikolons zwischen BEGIN
// und END und enden erst mit END;.
function splitStatements(source) {
  const statements=[];
  let current='', quote='', i=0;
  const push=()=>{const text=current.trim();if(text)statements.push(text);current=''};
  while (i<source.length) {
    const char=source[i], next=source[i+1];
    if (quote) {
      current+=char;
      if (char===quote) quote='';
      i++;
    } else if (char==='-' && next==='-') {
      const end=source.indexOf('\n',i);
      i=end<0?source.length:end+1;
      current+='\n';
    } else if (char==='/' && next==='*') {
      const end=source.indexOf('*/',i+2);
      i=end<0?source.length:end+2;
    } else if (char==="'" || char==='"' || char==='`') {
      quote=char;current+=char;i++;
    } else if (char===';') {
      const trigger=/^\s*CREATE\s+(?:TEMP\w*\s+)?TRIGGER\b/i.test(current);
      if (trigger && !/\bEND\s*$/i.test(current)) {current+=char;i++;continue;}
      push();i++;
    } else {
      current+=char;i++;
    }
  }
  push();
  return statements;
}

// D1 wandelt Wahrheitswerte in 0/1 und lehnt undefined ab; hier genauso, damit beide Wege gleich laufen.
function bindable(value) {
  if (value===undefined) throw Error('D1_TYPE_ERROR: Type undefined is not supported');
  return typeof value==='boolean'?Number(value):value;
}

class OrgDatabase {
  constructor(ctx) {
    this.ctx=ctx;
    this.sql=ctx.storage.sql;
    ctx.blockConcurrencyWhile(async()=>this.migrate());
  }
  migrate() {
    this.sql.exec('CREATE TABLE IF NOT EXISTS fuhrpark_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
    const done=new Set(this.sql.exec('SELECT name FROM fuhrpark_migrations').toArray().map(row=>row.name));
    const fresh=done.size===0;
    for (const [name,source] of migrations) {
      if (done.has(name)) continue;
      this.ctx.storage.transactionSync(()=>{
        for (const statement of splitStatements(source)) this.sql.exec(statement);
        this.sql.exec('INSERT INTO fuhrpark_migrations(name,applied_at) VALUES(?,?)',name,Date.now());
      });
    }
    // Die frühen Migrationen legen die drei Würzburger Startfahrzeuge an; neue Organisationen beginnen leer.
    if (fresh) this.sql.exec('DELETE FROM vehicles');
  }
  statement(sql,args) {
    const cursor=this.sql.exec(sql,...args.map(bindable));
    const results=cursor.toArray();
    const wrote=cursor.rowsWritten>0;
    const changes=wrote?this.sql.exec('SELECT changes() AS changes').one().changes:0;
    const lastRowId=wrote?this.sql.exec('SELECT last_insert_rowid() AS id').one().id:0;
    return {success:true,results,meta:{changes,last_row_id:lastRowId,rows_written:cursor.rowsWritten}};
  }
  async fetch(request) {
    const {op,statements=[]}=await request.json();
    try {
      if (op==='destroy') {
        await this.ctx.storage.deleteAll();
        return Response.json({ok:true,out:[]});
      }
      const run=()=>statements.map(({sql,args})=>this.statement(sql,args || []));
      const out=op==='batch'?this.ctx.storage.transactionSync(run):run();
      return Response.json({ok:true,out});
    } catch (error) {
      return Response.json({ok:false,error:String(error?.message || error)});
    }
  }
}

// D1-ähnliche Hülle um den Stub eines OrgDatabase-Objekts.
function durableDatabase(stub) {
  async function send(op,statements) {
    const response=await stub.fetch('https://org-db.invalid/query',{method:'POST',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({op,statements})});
    const data=await response.json();
    if (!data.ok) throw Error(data.error);
    return data.out;
  }
  class Statement {
    constructor(sql,args=[]) {this.sql=sql;this.args=args;}
    bind(...args) {return new Statement(this.sql,args);}
    async all() {return (await send('query',[{sql:this.sql,args:this.args}]))[0];}
    run() {return this.all();}
    async first(column) {
      const row=(await this.all()).results[0] ?? null;
      return column===undefined || !row ? row : row[column];
    }
    async raw() {return (await this.all()).results.map(row=>Object.values(row));}
  }
  return {
    prepare:sql=>new Statement(sql),
    batch:statements=>send('batch',statements.map(({sql,args})=>({sql,args}))),
    exec:sql=>send('batch',splitStatements(sql).map(text=>({sql:text,args:[]}))),
    destroy:()=>send('destroy',[])
  };
}

export {OrgDatabase,durableDatabase,splitStatements};
