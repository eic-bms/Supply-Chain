import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { SQLiteDocuments, DocumentLimitError } from '../worker/documents.js';
import entry, { PortalBackend } from '../worker/entry.js';
import { fixture, shipment } from './helpers/d1.mjs';

function localStorage() {
  const db=new DatabaseSync(':memory:');
  const storage={sql:{exec(query,...bindings){
    const statement=db.prepare(query);
    const values=bindings.map(value=>value instanceof ArrayBuffer?new Uint8Array(value):value);
    const rows=statement.columns().length?statement.all(...values):[];
    if (!statement.columns().length)statement.run(...values);
    return {toArray:()=>rows.map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value instanceof Uint8Array?value.buffer.slice(value.byteOffset,value.byteOffset+value.byteLength):value])))};
  }},transactionSync(action){db.exec('BEGIN');try{const result=action();db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}}};
  return {db,storage};
}

test('private SQLite documents round-trip across chunks and survive a failed replacement atomically',async()=>{
  const f=localStorage();try{
    const files=new SQLiteDocuments(f.storage);
    const bytes=Uint8Array.from({length:700000},(_,index)=>index%251);
    await files.put('shipment/file',bytes.buffer);
    assert.deepEqual(new Uint8Array(await new Response((await files.get('shipment/file')).body).arrayBuffer()),bytes);
    const original=f.storage.sql.exec;
    f.storage.sql.exec=(query,...args)=>{if(query.startsWith('INSERT INTO portal_file_parts')&&args[1]===1)throw Error('Injected disk failure');return original(query,...args);};
    await assert.rejects(files.put('shipment/file',new Uint8Array(600000).buffer),/disk failure/);
    f.storage.sql.exec=original;
    assert.deepEqual(new Uint8Array(await new Response((await files.get('shipment/file')).body).arrayBuffer()),bytes);
    await files.delete('shipment/file');assert.equal(await files.get('shipment/file'),null);
  }finally{f.db.close();}
});

test('document budget rejects new storage without losing existing data or enabling billing',async()=>{
  const f=localStorage();try{
    const files=new SQLiteDocuments(f.storage,3);
    await files.put('one',new Uint8Array([1,2,3]).buffer);
    await assert.rejects(files.put('two',new Uint8Array([4]).buffer),DocumentLimitError);
    assert.equal(await files.get('two'),null);
    await files.put('one',new Uint8Array([9]).buffer);
    assert.deepEqual(new Uint8Array(await new Response((await files.get('one')).body).arrayBuffer()),new Uint8Array([9]));
  }finally{f.db.close();}
});

test('free-plan entry preserves login, API authorization and financial document privacy behind its private binding',async()=>{
  const f=fixture(),disk=localStorage();try{
    const backend=new PortalBackend({storage:disk.storage},f.env);
    const env={PORTAL:{getByName(name){assert.equal(name,'portal');return backend;}},ASSETS:{fetch(){return new Response('EIC app');}}};
    const call=(path,actor='',method='GET',body)=>entry.fetch(new Request('http://portal.test'+path,{method,headers:{Origin:'http://portal.test',...(actor?{Authorization:'Bearer '+f.tokens[actor]}:{}),...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{})},body:body?body instanceof FormData?body:JSON.stringify(body):undefined}),env);
    assert.equal(await (await call('/')).text(),'EIC app');
    assert.equal((await call('/api/shipments')).status,401);
    assert.equal((await call('/api/missing')).status,404);
    const password='Local-free-runtime-password';
    assert.equal((await f.request('/users','admin','POST',{user:{name:'Free runtime fixture',username:'free.fixture',role:'sales',division:'solar',password}})).status,201);
    const login=await call('/api/login','','POST',{username:'free.fixture',password});assert.equal(login.status,200);assert.equal((await login.json()).user.role,'sales');
    const created=await call('/api/shipments','admin','POST',{shipment:shipment()});const id=(await created.json()).shipment.id;
    const form=new FormData();const content='Fixture file '.repeat(30000);form.append('file',new Blob([content],{type:'text/plain'}),'private.txt');form.append('financeOnly','true');
    const uploaded=await call('/api/shipments/'+id+'/files','admin','POST',form);assert.equal(uploaded.status,201);const fileId=(await uploaded.json()).file.id;
    assert.equal((await call('/api/files/'+fileId,'solar')).status,403);
    assert.equal(await (await call('/api/files/'+fileId,'admin')).text(),content);
    assert.ok(!JSON.stringify(await (await call('/api/shipments','solar')).json()).includes('private.txt'));
    f.sql.exec("CREATE TRIGGER fail_file_metadata BEFORE INSERT ON attachments BEGIN SELECT RAISE(ABORT,'fixture metadata failure'); END;");
    const failed=new FormData();failed.append('file',new Blob(['local'],{type:'text/plain'}),'failure.txt');
    const before=disk.db.prepare('SELECT COUNT(*) AS n FROM portal_files').get().n;
    assert.equal((await call('/api/shipments/'+id+'/files','admin','POST',failed)).status,500);
    assert.equal(disk.db.prepare('SELECT COUNT(*) AS n FROM portal_files').get().n,before);
  }finally{f.close();disk.db.close();}
});
