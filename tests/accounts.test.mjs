import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { fixture } from './helpers/d1.mjs';

test('only super admin manages accounts; all-division access can be narrowed without leaking credentials',async()=>{
  const f=fixture();
  try{
    const user={username:'manager.test',name:'Local sales manager',role:'sales',division:null,allDivisions:true,password:'Local-test-passphrase-2026'};
    assert.equal((await f.request('/users','supply','POST',{user})).status,403);
    assert.equal((await f.request('/users','solar')).status,403);
    assert.equal((await f.request('/users','admin','POST',{user:{...user,role:'admin'}})).status,400);
    const created=await f.request('/users','admin','POST',{user});assert.equal(created.status,201);
    assert.equal(created.data.user.allDivisions,true);assert.equal(created.data.user.division,null);
    assert.ok(!JSON.stringify(created.data).includes('password'));
    const accountId=created.data.user.id;
    const login=await f.request('/login',null,'POST',{username:user.username,password:user.password});assert.equal(login.status,200);
    assert.equal(login.data.user.allDivisions,true);
    const narrowed=await f.request('/users/'+accountId,'admin','PATCH',{changes:{division:'batteries',allDivisions:false}});
    assert.equal(narrowed.status,200);assert.equal(narrowed.data.user.division,'batteries');
    assert.equal((await f.request('/session',login.data.token)).data.user.allDivisions,false);
    assert.equal((await f.request('/users/'+accountId,'admin','PATCH',{changes:{disabled:true}})).status,200);
    assert.equal((await f.request('/session',login.data.token)).status,401);
    assert.equal((await f.request('/users/admin','admin','PATCH',{changes:{disabled:true}})).status,400);
    const newPassword='Updated-local-owner-passphrase';
    assert.equal((await f.request('/users/admin','admin','PATCH',{changes:{password:newPassword}})).status,200);
    assert.equal((await f.request('/session','admin')).status,401);
    assert.equal((await f.request('/login',null,'POST',{username:'admin',password:newPassword})).status,200);
  }finally{f.close();}
});

test('first super admin bootstrap requires its secret and cannot be reused',async()=>{
  const f=fixture();
  try{
    f.sql.exec('DELETE FROM sessions; DELETE FROM users;');
    const secret=randomBytes(32).toString('hex');f.env.BOOTSTRAP_SECRET=secret;
    const body={username:'owner',name:'Portal owner',password:'Unique-local-owner-passphrase'};
    assert.equal((await f.request('/bootstrap',null,'POST',body)).status,403);
    assert.equal((await f.request('/bootstrap',null,'POST',body,{'X-Bootstrap-Secret':secret})).status,201);
    assert.equal((await f.request('/bootstrap',null,'POST',body,{'X-Bootstrap-Secret':secret})).status,409);
    const login=await f.request('/login',null,'POST',{username:body.username,password:body.password});assert.equal(login.status,200);
    assert.equal(login.data.user.role,'admin');
    delete f.env.BOOTSTRAP_SECRET;
    assert.equal((await f.request('/bootstrap',null,'POST',body)).status,503);
  }finally{f.close();}
});
