import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, shipment } from './helpers/d1.mjs';
import { amountToMinor, amountFromMinor, normalizeFinance } from '../src/finance.js';

const finance={supplier:{amount:'9999.25',currency:'USD',paymentStatus:'unpaid'},shipping:{amount:'500.10',currency:'EUR',paymentStatus:'paid'},customs:{amount:'300.05',currency:'EGP',paymentStatus:'unpaid'}};

test('supplier, freight and customs amounts retain exact decimals and independent currency/payment states',()=>{
  assert.equal(amountToMinor('0.10'),10);assert.equal(amountToMinor('999999999999.99'),99999999999999);
  assert.equal(amountFromMinor(50010),'500.10');assert.equal(amountToMinor(''),null);
  assert.throws(()=>amountToMinor('-1'),/non-negative/);assert.throws(()=>amountToMinor('1.001'),/two decimal/);
  const normalized=normalizeFinance(finance);
  assert.equal(normalized.supplier.amountMinor,999925);assert.equal(normalized.shipping.currency,'EUR');assert.equal(normalized.customs.paymentStatus,'unpaid');
  assert.throws(()=>normalizeFinance({supplier:{amount:'5',currency:'GBP'}}),/Currency/);
  assert.throws(()=>normalizeFinance({supplier:{paymentStatus:'paid'}}),/Enter the amount/);
});

test('financial permission is enforced in API data, audit history, supply-chain edits and current sessions',async()=>{
  const f=fixture();
  try{
    const created=await f.request('/shipments','admin','POST',{shipment:{...shipment(),supplier:'Fixture vendor',finance}});assert.equal(created.status,201);const id=created.data.shipment.id;
    assert.equal(created.data.shipment.finance.supplier.amount,'9999.25');
    const denied=(await f.request('/shipments','solar')).data.shipments[0];assert.ok(!Object.hasOwn(denied,'finance'));assert.ok(!JSON.stringify(denied.events).includes('9999.25'));
    assert.equal((await f.request('/shipments/'+id,'supply','PATCH',{changes:{finance:{supplier:{paymentStatus:'paid'}}}})).status,403);
    assert.equal((await f.request('/shipments','supply','POST',{shipment:{...shipment('solar','DENIED'),finance}})).status,403);
    assert.equal((await f.request('/users/supply','admin','PATCH',{changes:{canViewFinance:true}})).status,200);
    const changed=await f.request('/shipments/'+id,'supply','PATCH',{changes:{finance:{supplier:{paymentStatus:'paid'}}},note:'Paid USD 9999.25'});assert.equal(changed.status,200);
    assert.equal(changed.data.shipment.finance.supplier.paymentStatus,'paid');assert.equal(changed.data.shipment.finance.shipping.amount,'500.10');
    const event=changed.data.shipment.events.find(e=>e.kind==='finance_updated');assert.equal(event.changes.before.finance.supplier.paymentStatus,'unpaid');assert.equal(event.changes.after.finance.supplier.paymentStatus,'paid');
    const stillDenied=(await f.request('/shipments','solar')).data.shipments[0];assert.ok(!JSON.stringify(stillDenied).includes('9999.25'));assert.ok(!JSON.stringify(stillDenied).includes('financeNote'));
    assert.equal((await f.request('/users/solar','admin','PATCH',{changes:{canViewFinance:true}})).status,200);
    assert.equal((await f.request('/session','solar')).data.user.canViewFinance,true);
    assert.equal((await f.request('/shipments','solar')).data.shipments[0].finance.shipping.currency,'EUR');
    assert.equal((await f.request('/shipments/'+id,'solar','PATCH',{changes:{finance:{supplier:{amount:'1'}}}})).status,403);
    assert.equal((await f.request('/users/solar','admin','PATCH',{changes:{canViewFinance:false}})).status,200);
    assert.ok(!Object.hasOwn((await f.request('/shipments','solar')).data.shipments[0],'finance'));
    assert.equal((await f.request('/users/batteries','admin','PATCH',{changes:{canViewFinance:true}})).status,200);
    assert.equal((await f.request('/shipments','batteries')).data.shipments.length,0);
  }finally{f.close();}
});

test('financial documents and their audit entries stay private without financial permission',async()=>{
  const f=fixture();
  try{
    const id=(await f.request('/shipments','admin','POST',{shipment:shipment()})).data.shipment.id;
    const form=new FormData();form.append('file',new Blob(['%PDF-1.4\n%%EOF'],{type:'application/pdf'}),'invoice.pdf');form.append('financeOnly','true');
    const deniedForm=new FormData();deniedForm.append('file',new Blob(['%PDF-1.4\n%%EOF'],{type:'application/pdf'}),'invoice.pdf');deniedForm.append('financeOnly','true');
    assert.equal((await f.request('/shipments/'+id+'/files','supply','POST',deniedForm)).status,403);
    const uploaded=await f.request('/shipments/'+id+'/files','admin','POST',form);assert.equal(uploaded.status,201);assert.equal(uploaded.data.file.financeOnly,true);
    const hidden=(await f.request('/shipments','solar')).data.shipments[0];assert.equal(hidden.files.length,0);assert.ok(!JSON.stringify(hidden.events).includes('invoice.pdf'));
    assert.equal((await f.request('/files/'+uploaded.data.file.id,'solar')).status,403);
    await f.request('/users/solar','admin','PATCH',{changes:{canViewFinance:true}});
    assert.equal((await f.request('/files/'+uploaded.data.file.id,'solar')).status,200);
    assert.equal((await f.request('/shipments','solar')).data.shipments[0].files[0].financeOnly,true);
  }finally{f.close();}
});

test('supplier identity stays visible and supplier changes are retained in the shipment audit',async()=>{
  const f=fixture();
  try{
    const id=(await f.request('/shipments','supply','POST',{shipment:{...shipment(),supplier:'Vendor A'}})).data.shipment.id;
    const changed=await f.request('/shipments/'+id,'supply','PATCH',{changes:{supplier:'Vendor B'}});assert.equal(changed.status,200);
    assert.equal((await f.request('/shipments','solar')).data.shipments[0].supplier,'Vendor B');
    const audit=changed.data.shipment.events.find(e=>e.changes.before?.supplier==='Vendor A');assert.equal(audit.changes.after.supplier,'Vendor B');
  }finally{f.close();}
});
