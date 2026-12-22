import test from 'node:test';
import assert from 'node:assert/strict';
import { dateOnly, addCalendarDays, calendarDaysBetween, remainingLabel } from '../src/schedule.js';

test('a 60-day shipment has 50 days left after ten calendar days',()=>{
  const arrival=addCalendarDays('2026-01-01',60);
  assert.equal(arrival,'2026-03-02');
  assert.equal(calendarDaysBetween('2026-01-11',arrival),50);
  assert.equal(remainingLabel(arrival,'in_transit','en','2026-01-11'),'50 days left');
  assert.equal(remainingLabel(arrival,'in_transit','ar','2026-01-11'),'متبقي ٥٠ يومًا');
  assert.equal(remainingLabel(arrival,'in_transit','en','2026-01-12'),'49 days left');
});

test('calendar calculations handle month/year boundaries, leap days and arrival extensions',()=>{
  assert.equal(addCalendarDays('2024-02-28',2),'2024-03-01');
  assert.equal(addCalendarDays('2026-12-22',20),'2027-01-11');
  assert.equal(calendarDaysBetween('2026-03-28','2026-03-31'),3);
  assert.equal(calendarDaysBetween('2026-01-11',addCalendarDays('2026-01-01',70)),60);
  assert.equal(dateOnly('2026-02-30'),null);
  assert.equal(addCalendarDays('2026-01-01',-1),'');
});

test('today, overdue, delivered and missing dates have accurate localized labels',()=>{
  assert.equal(remainingLabel('2026-03-02','in_transit','ar','2026-03-02'),'موعد الوصول اليوم');
  assert.equal(remainingLabel('2026-03-02','in_transit','en','2026-03-05'),'3 days overdue');
  assert.equal(remainingLabel('2026-03-02','in_transit','ar','2026-03-05'),'تأخير ٣ أيام');
  assert.equal(remainingLabel('2026-03-02','delivered','ar','2026-03-05'),'تم التسليم');
  assert.equal(remainingLabel(null,'booked','ar'),'لم يُحدد الموعد');
});
