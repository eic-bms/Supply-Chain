import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const compiled=ts.transpileModule(readFileSync(new URL('../src/reports.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const {reportCSV}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));

test('reports retain Arabic, audit values, commas, quotes and multiline reasons',()=>{
  const csv=reportCSV({title:'تاريخ الشحنة EIC',generatedAt:'2026-12-22',columns:['قبل','بعد','السبب'],rows:[['2026-01-01','2026-01-11','تأخير "الميناء", ثم الوصول\nتم التأكيد']]});
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('تاريخ الشحنة EIC'));
  assert.ok(csv.includes('"تأخير ""الميناء"", ثم الوصول\nتم التأكيد"'));
  assert.ok(csv.includes('"2026-01-01","2026-01-11"'));
});

test('CSV reports neutralize spreadsheet formulas, including leading whitespace',()=>{
  const csv=reportCSV({title:'Report',generatedAt:'Now',columns:['Value'],rows:[['=1+1'],['  +SUM(1,2)'],['@example'],['-2+3'],['ordinary text']]});
  assert.ok(csv.includes('"\'=1+1"'));assert.ok(csv.includes('"\'  +SUM(1,2)"'));
  assert.ok(csv.includes('"\'@example"'));assert.ok(csv.includes('"\'-2+3"'));assert.ok(csv.includes('"ordinary text"'));
});
