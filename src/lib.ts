import { dateOnly, calendarDaysBetween } from './schedule.js';
import { normalizeFinance, publicFinance } from './finance.js';
export const divisions = { solar: 'Solar panels', batteries: 'Batteries', equipment: 'Equipment' } as const;
export type Division = keyof typeof divisions;
export const statuses = { booked: 'Booked', in_transit: 'In transit', customs: 'At customs', arrived: 'Arrived', delivered: 'Delivered', exception: 'Needs attention' } as const;
export type Status = keyof typeof statuses;
export type User = { id: string; username: string; name: string; role: 'admin' | 'supply_manager' | 'sales'; division: Division | null; divisions?: Division[]; disabled?: boolean; allDivisions?: boolean; canViewFinance?: boolean };
export type Item = { description: string; sku: string; quantity: number; unit: string };
export type Finance = Record<'supplier'|'shipping'|'customs',{amount:string|null;currency:'USD'|'EUR'|'EGP';paymentStatus:'paid'|'unpaid'}>;
export type Attachment = { id: string; name: string; contentType: string; size: number; createdAt: string; financeOnly?: boolean };
export type AuditEvent = { id:string; kind?:string; summary:string; createdAt:string; actor:{name:string}; changes?:{ before?:Record<string,unknown>; after?:Record<string,unknown>; reason?:string; note?:string; financeNote?:string; financeOnly?:boolean; message?:string; response?:string; fileName?:string; [key:string]:unknown } };
export type UpdateRequest = { id:string; targetType:'shipment'|'order'; targetId:string; reference:string; division:Division; message:string; status:'open'|'answered'; response:string; requestedBy:{id:string;name:string}; answeredBy:{id:string;name:string}|null; createdAt:string; updatedAt:string; answeredAt:string|null };
export type Shipment = { id: string; reference: string; division: Division; customer: string; supplier: string; finance?: Finance; origin: string; destination: string; carrier: string; location: string; containerNo: string; billOfLading: string; eta: string | null; submissionDate: string; status: Status; notes: string; contents: Item[]; createdAt: string; updatedAt: string; events: AuditEvent[]; files: Attachment[] };
export type Order = { id: string; reference: string; division: Division; customer: string; notes: string; requestedDate: string; status: string; createdAt: string; updatedAt?: string; events?: AuditEvent[]; submittedBy: { name: string } };
export const apiBase = (import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
export async function api<T>(path: string, token: string, method = 'GET', body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  const response = await fetch(apiBase + '/api' + path, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(!form && body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? form ? body : JSON.stringify(body) : undefined });
  let data: { error?: string };
  try { data = await response.json() as { error?: string }; } catch { throw new Error(`Request failed (${response.status})`); }
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data as T;
}
export function stamp(value: string | null, time = false) { return value ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', ...(time ? { hour: '2-digit', minute: '2-digit' } as const : {}) }).format(new Date(value)) : 'Not scheduled'; }
export function download(name: string, data: Blob | string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(typeof data === 'string' ? new Blob([data], { type }) : data);
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const fields = ['reference', 'division', 'customer', 'supplier', 'origin', 'destination', 'carrier', 'location', 'containerNo', 'billOfLading', 'eta', 'submissionDate', 'status', 'notes', 'contents', 'createdAt', 'updatedAt'] as const;
// Quote every cell, including formula-looking values, and neutralise spreadsheet formulas.
export function toCSV(rows: Shipment[], includeFinance = false) {
  const columns = includeFinance ? [...fields, 'finance' as const] : [...fields];
  return '\uFEFF' + [columns.join(','), ...rows.map(row => columns.map(key => {
    const value = key === 'contents' ? JSON.stringify(row.contents) : key === 'finance' ? JSON.stringify(row.finance ?? publicFinance({})) : String(row[key] ?? '');
    return '"' + (/^[\s]*[=+\-@\t\r]/.test(value) ? "'" + value : value).replace(/"/g, '""') + '"';
  }).join(','))].join('\r\n');
}
export function parseCSV(text: string): Record<string, string>[] {
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false;
  const source = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i++) { const c = source[i]; if (c === '"') { if (quoted && source[i + 1] === '"') { cell += '"'; i++; } else if (!cell || quoted) quoted = !quoted; else throw new Error('Invalid CSV quotes'); } else if (c === ',' && !quoted) { row.push(cell); cell = ''; } else if ((c === '\n' || c === '\r') && !quoted) { if (c === '\r' && source[i + 1] === '\n') i++; row.push(cell); if (row.some(Boolean)) rows.push(row); row = []; cell = ''; } else cell += c; }
  if (quoted) throw new Error('An imported CSV cell has an unclosed quote');
  row.push(cell); if (row.some(Boolean)) rows.push(row);
  const header = rows.shift(); if (!header || !header.includes('reference') || !header.includes('division')) throw new Error('CSV needs reference and division columns. Use the template.');
  if (new Set(header).size !== header.length) throw new Error('Duplicate CSV column names');
  return rows.map((cells, i) => { if (cells.length !== header.length) throw new Error(`CSV row ${i + 2} has the wrong number of columns`); return Object.fromEntries(header.map((h, n) => [h, cells[n]])); });
}
export function importRows(text: string, json: boolean): Partial<Shipment>[] {
  const parsed = json ? JSON.parse(text) : parseCSV(text);
  const rows = Array.isArray(parsed) ? parsed : parsed.shipments;
  if (!Array.isArray(rows) || !rows.length || rows.length > 200) throw new Error('Import between 1 and 200 shipments');
  const seen = new Set<string>();
  return rows.map((r, i) => {
    if (!r || typeof r !== 'object' || typeof r.reference !== 'string' || !r.reference.trim() || typeof r.division !== 'string' || !Object.hasOwn(divisions, r.division) || (r.status && (typeof r.status !== 'string' || !Object.hasOwn(statuses, r.status)))) throw new Error(`Check reference, division and status in row ${i + 1}`);
    const duration = calendarDaysBetween(r.submissionDate,r.eta);
    if (!dateOnly(r.eta) || !dateOnly(r.submissionDate) || duration === null || duration < 0) throw new Error('Row '+(i+1)+' needs a valid submission date and expected arrival date');
    const key = r.division + ':' + r.reference.trim(); if (seen.has(key)) throw new Error(`Duplicate reference in row ${i + 1}`); seen.add(key);
    let contents: unknown;
    try { contents = typeof r.contents === 'string' ? JSON.parse(r.contents || '[]') : r.contents || []; } catch { throw new Error(`Invalid contents in row ${i + 1}`); }
    if (!Array.isArray(contents)) throw new Error(`Invalid contents in row ${i + 1}`);
    let finance: Finance | undefined;
    if (r.finance !== undefined && r.finance !== '') {
      try { finance = publicFinance(normalizeFinance(typeof r.finance === 'string' ? JSON.parse(r.finance) : r.finance)); }
      catch { throw new Error(`Invalid financial details in row ${i + 1}`); }
    }
    return { ...Object.fromEntries(fields.filter(f => !['createdAt', 'updatedAt', 'contents'].includes(f)).map(f => [f, r[f] || (f === 'status' ? 'booked' : '')])), contents, ...(finance ? { finance } : {}) };
  });
}
export const demoUser: User = { id: 'demo', username: 'demo', name: 'Alex Morgan', role: 'supply_manager', division: null, canViewFinance: true };
export function demoShipments(): Shipment[] {
  const now = Date.now(); const date = (days: number) => new Date(now + days * 86400000).toISOString();
  const data: [string, Division, string, string, string, Status, number, string, string][] = [
    ['SHP-2026-084', 'solar', 'JA Solar · 580W modules', 'Shanghai, China', 'Alexandria, Egypt', 'in_transit', 6, 'Red Sea · on schedule', 'MSCU 748291-6'],
    ['SHP-2026-083', 'batteries', 'Deye · Lithium storage systems', 'Ningbo, China', 'Sokhna, Egypt', 'customs', 1, 'Sokhna port · clearance in progress', 'COSU 392104-8'],
    ['SHP-2026-082', 'equipment', 'Huawei · Hybrid inverters', 'Shenzhen, China', 'Alexandria, Egypt', 'exception', -2, 'Jeddah · awaiting vessel connection', 'OOLU 930182-4'],
    ['SHP-2026-081', 'solar', 'LONGi · Hi-MO modules', 'Qingdao, China', 'Alexandria, Egypt', 'booked', 18, 'Supplier warehouse · loading scheduled', 'TCLU 651093-2'],
    ['SHP-2026-080', 'batteries', 'Pylontech · US5000 batteries', 'Shanghai, China', 'Cairo warehouse, Egypt', 'delivered', -4, 'Cairo warehouse · received', 'MSCU 204158-9'],
    ['SHP-2026-079', 'equipment', 'Sungrow · Installation equipment', 'Ningbo, China', 'Sokhna, Egypt', 'arrived', 0, 'Sokhna port · unloading complete', 'EISU 849302-1'],
  ];
  return data.map((r, i) => ({ id: 'sample-' + i, reference: r[0], division: r[1], customer: r[2], supplier: r[2].split(' · ')[0], origin: r[3], destination: r[4], status: r[5], eta: date(r[6]), submissionDate: date(-10-i).slice(0,10), location: r[7], containerNo: r[8], billOfLading: 'BL-26-' + (92034 + i), carrier: i % 2 ? 'COSCO Shipping' : 'MSC', notes: i === 2 ? 'Vessel connection delayed. Logistics is confirming the revised arrival date.' : 'Shipment documentation reviewed. Next update will be added by the logistics team.', contents: [{ description: r[2].split(' · ')[1], sku: 'SKU-' + (5800 + i), quantity: i % 2 ? 120 : 720, unit: 'units' }], createdAt: date(-10 - i), updatedAt: date(-i / 8), events: [{ id: 'evt-' + i, summary: r[7], createdAt: date(-i / 8), actor: { name: 'Logistics team' } }, { id: 'book-' + i, summary: 'Booking confirmed and shipment created', createdAt: date(-10 - i), actor: { name: 'Logistics team' } }], files: [] }));
}
