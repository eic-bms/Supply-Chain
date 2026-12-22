import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

// Match Vite's compile step while keeping the tests entirely local and offline.
async function loadSource(name) {
  const source = readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
  } }).outputText.replaceAll('import.meta.env', '({})').replace(/(['"])\.\/(schedule|finance)\.js\1/g,(_,quote,name)=>JSON.stringify(new URL('../src/'+name+'.js',import.meta.url).href));
  return import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));
}
const { shipmentStatusLabels, orderStatusLabel, formatStamp, historySummary } = await loadSource('localization.ts');
const { statuses, demoShipments, toCSV, importRows } = await loadSource('lib.ts');

test('all six canonical shipment states have Arabic labels and retain their API keys', () => {
  assert.deepEqual(shipmentStatusLabels.ar, {
    booked: 'تم الحجز', in_transit: 'قيد النقل', customs: 'بالتخليص الجمركي',
    arrived: 'وصلت', delivered: 'تم التسليم', exception: 'تحتاج متابعة',
  });
  assert.deepEqual(shipmentStatusLabels.en, statuses);
  assert.deepEqual(Object.keys(shipmentStatusLabels.ar), Object.keys(statuses));
});

test('sales request states are localized, including safe unknown-state fallback', () => {
  const arabic = ['تم الإرسال', 'قيد المراجعة', 'مقبول', 'مرفوض', 'تم التحويل'];
  const english = ['Submitted', 'Under review', 'Accepted', 'Declined', 'Converted'];
  ['submitted', 'reviewing', 'accepted', 'declined', 'converted'].forEach((state, index) => {
    assert.equal(orderStatusLabel(state, 'ar'), arabic[index]);
    assert.equal(orderStatusLabel(state, 'en'), english[index]);
  });
  assert.equal(orderStatusLabel('future_state', 'ar'), 'حالة غير معروفة');
  assert.equal(orderStatusLabel('constructor', 'en'), 'Unknown status');
});

test('dates, times and missing-date feedback follow the selected language', () => {
  const date = new Date(2026, 11, 22, 15, 45).toISOString();
  assert.match(formatStamp(date, 'ar'), /ديسمبر/);
  assert.match(formatStamp(date, 'ar', true), /٠٣:٤٥/);
  assert.match(formatStamp(date, 'en'), /22 Dec 2026/);
  assert.match(formatStamp(date, 'en', true), /15:45/);
  assert.equal(formatStamp(null, 'ar'), 'لم يُحدد بعد');
  assert.equal(formatStamp('bad-date', 'ar'), 'تاريخ غير صالح');
});

test('automatic history and status labels translate without rewriting user notes', () => {
  assert.equal(historySummary('Shipment created', 'ar'), 'تم إنشاء الشحنة');
  assert.equal(historySummary('Shipment updated', 'ar'), 'تم تحديث الشحنة');
  assert.equal(historySummary('Shipment file added', 'ar'), 'تمت إضافة مستند للشحنة');
  assert.equal(historySummary('Booking confirmed and shipment created', 'ar'), 'تم تأكيد الحجز وإنشاء الشحنة');
  assert.equal(historySummary('in_transit', 'ar'), 'قيد النقل');
  assert.equal(historySummary('At customs', 'ar'), 'بالتخليص الجمركي');
  assert.equal(historySummary('نشر تحديث', 'en'), 'Shipment updated');
  for (const note of ['Shipment created for Alexandria customer', 'وصلت الشحنة إلى الميناء', 'constructor']) {
    assert.equal(historySummary(note, 'ar'), note);
    assert.equal(historySummary(note, 'en'), note);
  }
});

test('Arabic display does not change CSV/JSON status values or import compatibility', () => {
  const records = demoShipments();
  records.forEach(record => assert.match(shipmentStatusLabels.ar[record.status], /[\u0600-\u06ff]/));
  const csv = toCSV(records);
  assert.ok(!csv.includes('قيد النقل'));
  const fromCSV = importRows(csv, false);
  const fromJSON = importRows(JSON.stringify({ shipments: records }), true);
  assert.deepEqual(fromCSV.map(row => row.status), records.map(row => row.status));
  assert.deepEqual(fromJSON.map(row => row.status), records.map(row => row.status));
  assert.deepEqual(fromCSV.map(row => row.eta), records.map(row => row.eta));
});

test('financial CSV is opt-in and preserves the three separate amounts, currencies and payment states', () => {
  const record = demoShipments()[0];
  record.supplier = 'شركة المورد';
  record.finance = {
    supplier: { amount: '12345.67', currency: 'USD', paymentStatus: 'paid' },
    shipping: { amount: '450.20', currency: 'EUR', paymentStatus: 'unpaid' },
    customs: { amount: '3000.00', currency: 'EGP', paymentStatus: 'paid' },
  };
  const ordinary = toCSV([record]);
  assert.ok(!ordinary.includes('finance'));
  assert.ok(!ordinary.includes('12345.67'));
  assert.equal(importRows(ordinary, false)[0].finance, undefined);
  const restored = importRows(toCSV([record], true), false)[0];
  assert.equal(restored.supplier, record.supplier);
  assert.deepEqual(restored.finance, record.finance);
  assert.deepEqual(importRows(JSON.stringify([record]), true)[0].finance, record.finance);
  assert.throws(() => importRows(JSON.stringify([{...record, finance:{shipping:{amount:'10',currency:'GBP'}}}]), true), /Invalid financial/);
});
