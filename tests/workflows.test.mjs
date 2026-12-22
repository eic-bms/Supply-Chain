import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, shipment, order } from './helpers/d1.mjs';

test('supply chain creates dated shipments; sales cannot create, edit or upload them', async () => {
  const f = fixture();
  try {
    assert.equal((await f.request('/shipments','solar','POST',{shipment:shipment()})).status,403);
    for (const bad of [{...shipment(),eta:''},{...shipment(),submissionDate:''},{...shipment(),eta:'2025-12-31'},{...shipment(),eta:'2026-02-30'}]) {
      assert.equal((await f.request('/shipments','supply','POST',{shipment:bad})).status,400);
    }
    const created = await f.request('/shipments','supply','POST',{shipment:shipment()});
    assert.equal(created.status,201);
    assert.equal(created.data.shipment.submissionDate,'2026-01-01');
    assert.equal(created.data.shipment.events[0].actor.name,'supply');
    assert.equal(created.data.shipment.events[0].changes.after.eta,'2026-03-02');
    const id = created.data.shipment.id;
    assert.equal((await f.request('/shipments/'+id,'solar','PATCH',{changes:{status:'delivered'}})).status,403);
    const file = new FormData(); file.append('file',new Blob(['%PDF-1.4\n%%EOF'],{type:'application/pdf'}),'datasheet.pdf');
    assert.equal((await f.request('/shipments/'+id+'/files','solar','POST',file)).status,403);
  } finally { f.close(); }
});

test('date/duration changes require a reason and retain immutable before/after audit', async () => {
  const f=fixture();
  try {
    const id=(await f.request('/shipments','supply','POST',{shipment:shipment()})).data.shipment.id;
    assert.equal((await f.request('/shipments/'+id,'supply','PATCH',{changes:{eta:'2026-03-12'}})).status,400);
    assert.equal(f.sql.prepare('SELECT eta FROM shipments WHERE id=?').get(id).eta,'2026-03-02');
    assert.equal(f.sql.prepare('SELECT count(*) AS n FROM shipment_events').get().n,1);
    const changed=await f.request('/shipments/'+id,'supply','PATCH',{changes:{eta:'2026-03-12'},delayReason:'Vessel rescheduled'});
    assert.equal(changed.status,200);
    const event=changed.data.shipment.events.find(e=>e.kind==='rescheduled');
    assert.equal(event.changes.before.eta,'2026-03-02'); assert.equal(event.changes.after.eta,'2026-03-12');
    assert.equal(event.changes.reason,'Vessel rescheduled'); assert.equal(event.actor.name,'supply');
    assert.equal((await f.request('/shipments/'+id,'supply','PATCH',{changes:{submissionDate:'2026-01-02'}})).status,400);
    assert.equal((await f.request('/shipments/'+id,'supply','PATCH',{changes:{createdAt:'2000-01-01'}})).status,400);
    assert.equal((await f.request('/shipment-events/'+event.id,'admin','PATCH',{summary:'rewrite'})).status,404);
  } finally { f.close(); }
});

test('single-division and all-division sales managers receive only their authorized data', async () => {
  const f=fixture();
  try {
    for(const division of ['solar','batteries','equipment']) assert.equal((await f.request('/shipments','supply','POST',{shipment:shipment(division,division)})).status,201);
    assert.deepEqual((await f.request('/shipments','solar')).data.shipments.map(s=>s.division),['solar']);
    assert.equal((await f.request('/shipments','all')).data.shipments.length,3);
    assert.equal((await f.request('/orders','solar','POST',{order:order('batteries')})).status,403);
    assert.equal((await f.request('/orders','all','POST',{order:order('batteries')})).status,201);
    assert.equal((await f.request('/orders','solar')).data.orders.length,0);
    assert.equal((await f.request('/orders','all')).data.orders.length,1);
    const profile=(await f.request('/session','all')).data.user;
    assert.equal(profile.allDivisions,true);assert.equal(profile.division,null);
    assert.ok(!JSON.stringify(profile).includes('password'));
  } finally { f.close(); }
});

test('only supply chain and super admin change sales request status, with conflict guards and history', async () => {
  const f=fixture();
  try {
    assert.equal((await f.request('/orders','supply','POST',{order:order()})).status,403);
    const id=(await f.request('/orders','solar','POST',{order:order()})).data.order.id;
    assert.equal((await f.request('/orders/'+id,'solar','PATCH',{status:'accepted'})).status,403);
    assert.equal((await f.request('/orders/'+id,'supply','PATCH',{status:'unknown'})).status,400);
    assert.equal((await f.request('/orders/'+id,'supply','PATCH',{status:'reviewing',previousStatus:'submitted',note:'Checking stock'})).status,200);
    assert.equal((await f.request('/orders/'+id,'supply','PATCH',{status:'accepted',previousStatus:'submitted'})).status,409);
    const current=(await f.request('/orders','solar')).data.orders[0];
    assert.equal(current.status,'reviewing');assert.equal(current.events.length,2);
    const event=current.events.find(e=>e.kind==='status_changed');
    assert.equal(event.changes.before.status,'submitted');assert.equal(event.changes.after.status,'reviewing');
    assert.equal(event.changes.reason,'Checking stock');
  } finally { f.close(); }
});

test('status update requests stay in division scope and both request and answer enter the target audit', async () => {
  const f=fixture();
  try {
    const solar=(await f.request('/shipments','supply','POST',{shipment:shipment()})).data.shipment.id;
    const battery=(await f.request('/shipments','supply','POST',{shipment:shipment('batteries','BAT')})).data.shipment.id;
    assert.equal((await f.request('/update-requests','solar','POST',{targetType:'shipment',targetId:battery,message:'Please update'})).status,403);
    const created=await f.request('/update-requests','solar','POST',{targetType:'shipment',targetId:solar,message:'Please confirm arrival'});
    assert.equal(created.status,201);
    assert.equal((await f.request('/update-requests','solar','POST',{targetType:'shipment',targetId:solar,message:'Again'})).status,409);
    assert.equal((await f.request('/update-requests','batteries')).data.requests.length,0);
    assert.equal((await f.request('/update-requests','supply')).data.requests.length,1);
    assert.equal((await f.request('/update-requests/'+created.data.id,'solar','PATCH',{response:'Pretend answer'})).status,403);
    assert.equal((await f.request('/update-requests/'+created.data.id,'supply','PATCH',{response:''})).status,400);
    assert.equal((await f.request('/update-requests/'+created.data.id,'supply','PATCH',{response:'Carrier confirmed the arrival window'})).status,200);
    assert.equal((await f.request('/update-requests/'+created.data.id,'supply','PATCH',{response:'Overwrite'})).status,409);
    const request=(await f.request('/update-requests','solar')).data.requests[0];
    assert.equal(request.status,'answered');assert.equal(request.answeredBy.name,'supply');
    const audit=(await f.request('/shipments','solar')).data.shipments[0].events;
    assert.ok(audit.some(e=>e.kind==='update_requested'&&e.changes.message==='Please confirm arrival'));
    assert.ok(audit.some(e=>e.kind==='update_answered'&&e.changes.response==='Carrier confirmed the arrival window'));
  } finally { f.close(); }
});

test('private shipment documents require current division access and uploads are audited', async () => {
  const f=fixture();
  try {
    const id=(await f.request('/shipments','supply','POST',{shipment:shipment('batteries','BAT')})).data.shipment.id;
    const form=new FormData();form.append('file',new Blob(['%PDF-1.4\n%%EOF'],{type:'application/pdf'}),'datasheet.pdf');
    const uploaded=await f.request('/shipments/'+id+'/files','supply','POST',form);assert.equal(uploaded.status,201);
    assert.equal((await f.request('/files/'+uploaded.data.file.id,'solar')).status,403);
    assert.equal((await f.request('/files/'+uploaded.data.file.id,'all')).status,200);
    assert.ok((await f.request('/shipments','all')).data.shipments[0].events.some(e=>e.kind==='file_added'&&e.changes.fileName==='datasheet.pdf'));
  } finally { f.close(); }
});
