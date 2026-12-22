import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";

test("D1 schema creates the expected tables and enforces account/role scope constraints", () => {
  const schema = readFileSync(new URL("../worker/schema.sql", import.meta.url), "utf8");
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(schema);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((row) => row.name);
    assert.deepEqual(tables, ["attachments", "login_attempts", "order_events", "orders", "sessions", "shipment_events", "shipments", "update_requests", "users"]);
    assert.throws(() => db.prepare("INSERT INTO users (id, username, name, role, division, password_salt, password_hash, password_iterations, created_at, updated_at) VALUES ('u', 'u', 'User', 'sales', NULL, 's', 'h', 1, 't', 't')").run(), /CHECK constraint failed/);
    assert.throws(() => db.prepare("INSERT INTO shipments (id, division, reference, status, created_by, created_at, updated_at) VALUES ('s', 'solar', 'REF-1', 'bogus', 'missing', 't', 't')").run(), /CHECK constraint failed/);
  } finally {
    db.close();
  }
});

test('additive migrations preserve existing accounts and match the fresh schema',()=>{
  const migrated=new DatabaseSync(':memory:'),fresh=new DatabaseSync(':memory:');
  try{
    const directory=new URL('../worker/migrations/',import.meta.url),files=readdirSync(directory).filter(name=>name.endsWith('.sql')).sort();
    migrated.exec(readFileSync(new URL(files[0],directory),'utf8'));
    migrated.prepare("INSERT INTO users (id,username,name,role,division,password_salt,password_hash,password_iterations,created_at,updated_at) VALUES ('legacy','legacy','Legacy sales','sales','solar','s','h',600000,'2026-01-01','2026-01-01')").run();
    migrated.prepare("INSERT INTO shipments (id,division,reference,status,created_by,created_at,updated_at) VALUES ('legacy-shipment','solar','LEGACY','booked','legacy','2026-01-01T10:00:00Z','2026-01-01T10:00:00Z')").run();
    for(const name of files.slice(1)){
      migrated.exec(readFileSync(new URL(name,directory),'utf8'));
      if(name==='0003_supplier_finance.sql')migrated.prepare("INSERT INTO users (id,username,name,role,division,password_salt,password_hash,password_iterations,created_at,updated_at,all_divisions,can_view_finance) VALUES ('legacy-all','legacy.all','Legacy all','sales','solar','s','h',600000,'2026-01-01','2026-01-01',1,1)").run();
    }
    assert.equal(migrated.prepare("SELECT all_divisions FROM users WHERE id='legacy'").get().all_divisions,0);
    assert.deepEqual(JSON.parse(migrated.prepare("SELECT divisions_json FROM users WHERE id='legacy'").get().divisions_json),['solar']);
    const all=migrated.prepare("SELECT all_divisions,can_view_finance,divisions_json FROM users WHERE id='legacy-all'").get();
    assert.equal(all.all_divisions,1);assert.equal(all.can_view_finance,1);assert.equal(all.divisions_json,'[]');
    assert.equal(migrated.prepare("SELECT submission_date FROM shipments WHERE id='legacy-shipment'").get().submission_date,'2026-01-01');
    fresh.exec(readFileSync(new URL('../worker/schema.sql',import.meta.url),'utf8'));
    const names=db=>db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(row=>row.name);
    assert.deepEqual(names(migrated),names(fresh));
    for(const table of names(fresh)){
      const columns=db=>db.prepare('PRAGMA table_info('+table+')').all().map(({name,type,notnull,dflt_value,pk})=>({name,type,notnull,dflt_value,pk}));
      assert.deepEqual(columns(migrated),columns(fresh));
    }
  }finally{migrated.close();fresh.close();}
});
