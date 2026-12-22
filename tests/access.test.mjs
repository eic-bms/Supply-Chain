import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { accessibleDivisions } from '../src/access.js';
import { fixture, shipment, order } from './helpers/d1.mjs';

test('selected divisions retain legacy single/all access and fail closed for unknown membership',()=>{
  assert.deepEqual(accessibleDivisions({role:'sales',division:'solar'}),['solar']);
  assert.deepEqual(accessibleDivisions({role:'sales',division:'solar',divisions:['batteries','solar']}),['solar','batteries']);
  assert.deepEqual(accessibleDivisions({role:'sales',division:'solar',divisions:[]}),[]);
  assert.deepEqual(accessibleDivisions({role:'sales',division:'solar',divisions_json:'["unknown"]'}),[]);
  assert.deepEqual(accessibleDivisions({role:'sales',allDivisions:true}),['solar','batteries','equipment']);
  assert.deepEqual(accessibleDivisions({role:'supply_manager'}),['solar','batteries','equipment']);
});

test('a multi-division sales account can access only selected shipments, orders, update requests and files; narrowing applies to its existing session',async()=>{
 const f=fixture();try{
  const password='Test1234';
  const created=await f.request('/users','admin','POST',{user:{name:'Selected departments',username:'selected.test',role:'sales',divisions:['solar','batteries'],allDivisions:false,password}});
  assert.equal(created.status,201);assert.deepEqual(created.data.user.divisions,['solar','batteries']);assert.equal(created.data.user.allDivisions,false);
  const accountId=created.data.user.id;
  const login=await f.request('/login',null,'POST',{username:'selected.test',password});assert.equal(login.status,200);const token=login.data.token;
  const shipments={},files={};
  for(const division of ['solar','batteries','equipment']){
   const row=(await f.request('/shipments','admin','POST',{shipment:{...shipment(division,division),finance:{supplier:{amount:'123.45',currency:'USD',paymentStatus:'paid'}}}})).data.shipment;shipments[division]=row;
   assert.equal((await f.request('/orders','admin','POST',{order:order(division)})).status,201);
   assert.equal((await f.request('/update-requests','admin','POST',{targetType:'shipment',targetId:row.id,message:'Local status request'})).status,201);
   const form=new FormData();form.append('file',new Blob(['Local '+division],{type:'text/plain'}),division+'.txt');files[division]=(await f.request('/shipments/'+row.id+'/files','admin','POST',form)).data.file;
  }
  for(const [path,key] of [['/shipments','shipments'],['/orders','orders'],['/update-requests','requests']])assert.deepEqual([...new Set((await f.request(path,token)).data[key].map(row=>row.division))].sort(),['batteries','solar']);
  assert.equal((await f.request('/files/'+files.batteries.id,token)).status,200);assert.equal((await f.request('/files/'+files.equipment.id,token)).status,403);
  assert.equal((await f.request('/orders',token,'POST',{order:order('batteries')})).status,201);assert.equal((await f.request('/orders',token,'POST',{order:order('equipment')})).status,403);
  assert.equal((await f.request('/update-requests',token,'POST',{targetType:'shipment',targetId:shipments.batteries.id,message:'Local request'})).status,201);
  assert.equal((await f.request('/update-requests',token,'POST',{targetType:'shipment',targetId:shipments.equipment.id,message:'Not allowed'})).status,403);
  assert.equal((await f.request('/users/'+accountId,token,'PATCH',{changes:{allDivisions:true}})).status,403);
  assert.equal((await f.request('/users/'+accountId,'admin','PATCH',{changes:{divisions:['batteries'],canViewFinance:true}})).status,200);
  assert.deepEqual((await f.request('/session',token)).data.user.divisions,['batteries']);
  assert.deepEqual((await f.request('/shipments',token)).data.shipments.map(row=>row.division),['batteries']);
  assert.equal((await f.request('/files/'+files.solar.id,token)).status,403);assert.equal((await f.request('/files/'+files.equipment.id,token)).status,403);
  for(const [path,key] of [['/orders','orders'],['/update-requests','requests']])assert.ok((await f.request(path,token)).data[key].every(row=>row.division==='batteries'));
  assert.equal((await f.request('/users/'+accountId,'admin','PATCH',{changes:{allDivisions:true}})).status,200);
  assert.equal((await f.request('/shipments',token)).data.shipments.length,3);
  assert.equal((await f.request('/users/'+accountId,'admin','PATCH',{changes:{division:'equipment',allDivisions:false}})).status,200);
  assert.deepEqual((await f.request('/session',token)).data.user.divisions,['equipment']);
 }finally{f.close();}
});

test('empty, duplicate, unknown and conflicting division selections are rejected without changing access',async()=>{
 const f=fixture();try{
  for(const changes of [{divisions:[]},{divisions:['solar','solar']},{divisions:['unknown']},{divisions:'solar'},{divisions:['batteries'],division:'solar'},{divisions:['unknown'],allDivisions:true}])assert.equal((await f.request('/users/solar','admin','PATCH',{changes})).status,400);
  assert.deepEqual((await f.request('/session','solar')).data.user.divisions,['solar']);
  assert.equal((await f.request('/users/solar','supply','PATCH',{changes:{divisions:['solar','batteries']}})).status,403);
 }finally{f.close();}
});

test('account creation and password changes accept eight characters, reject seven and preserve session revocation',async()=>{
 const f=fixture();try{
  const user={name:'Eight character fixture',username:'eight.test',role:'sales',divisions:['solar','batteries'],password:'Test123'};
  assert.equal((await f.request('/users','admin','POST',{user})).status,400);
  const created=await f.request('/users','admin','POST',{user:{...user,password:'Test1234'}});assert.equal(created.status,201);
  const login=await f.request('/login',null,'POST',{username:user.username,password:'Test1234'});assert.equal(login.status,200);
  assert.equal((await f.request('/users/'+created.data.user.id,'admin','PATCH',{changes:{password:'Test567'}})).status,400);
  assert.equal((await f.request('/users/'+created.data.user.id,'admin','PATCH',{changes:{password:'Test5678'}})).status,200);
  assert.equal((await f.request('/session',login.data.token)).status,401);
  assert.equal((await f.request('/login',null,'POST',{username:user.username,password:'Test5678'})).status,200);
  assert.equal((await f.request('/users','admin','POST',{user:{...user,username:'too.long',password:'x'.repeat(257)}})).status,400);
 }finally{f.close();}
});

test('first-owner setup uses the same eight-character minimum',async()=>{
 const f=fixture();try{
  f.sql.exec('DELETE FROM sessions; DELETE FROM users;');
  const secret=randomBytes(32).toString('hex');f.env.BOOTSTRAP_SECRET=secret;
  const body={username:'owner',name:'Local owner',password:'Test123'};
  assert.equal((await f.request('/bootstrap',null,'POST',body,{'X-Bootstrap-Secret':secret})).status,400);
  assert.equal((await f.request('/bootstrap',null,'POST',{...body,password:'Test1234'},{'X-Bootstrap-Secret':secret})).status,201);
 }finally{f.close();}
});
