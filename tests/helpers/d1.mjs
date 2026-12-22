import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import worker from '../../worker/index.js';

export function fixture() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('../../worker/schema.sql', import.meta.url), 'utf8'));
  const prepare = (query, values = []) => ({
    bind(...next) { return prepare(query, next); },
    async first() { return sql.prepare(query).get(...values) || null; },
    async all() { return { results: sql.prepare(query).all(...values) }; },
    async run() { return { success: true, meta: { changes: Number(sql.prepare(query).run(...values).changes) } }; },
  });
  const DB = { prepare, async batch(statements) {
    sql.exec('BEGIN');
    try { const result = []; for (const statement of statements) result.push(await statement.run()); sql.exec('COMMIT'); return result; }
    catch (error) { sql.exec('ROLLBACK'); throw error; }
  } };
  const objects = new Map();
  const env = { DB, ALLOWED_ORIGINS: 'http://portal.test', FILES: {
    async put(key, data) { objects.set(key, new Uint8Array(data)); },
    async get(key) { return objects.has(key) ? { body: objects.get(key) } : null; },
    async delete(key) { objects.delete(key); },
  } };
  const tokens = {};
  for (const [id, role, division, all] of [['admin','admin',null,0],['supply','supply_manager',null,0],['solar','sales','solar',0],['all','sales','solar',1],['batteries','sales','batteries',0]]) {
    sql.prepare("INSERT INTO users (id,username,name,role,division,password_salt,password_hash,password_iterations,created_at,updated_at,all_divisions) VALUES (?,?,?,?,?,'00','00',600000,?,?,?)")
      .run(id, id, id, role, division, new Date().toISOString(), new Date().toISOString(), all);
    tokens[id] = randomBytes(32).toString('hex');
    sql.prepare('INSERT INTO sessions (token_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)').run(createHash('sha256').update(tokens[id]).digest('hex'), id, new Date(Date.now()+3600000).toISOString(), new Date().toISOString());
  }
  return { sql, env, tokens, close: () => sql.close(), async request(path, actor = 'admin', method = 'GET', body, extraHeaders = {}) {
    const headers = { ...extraHeaders, Origin: 'http://portal.test', ...(actor ? { Authorization: 'Bearer '+(tokens[actor] || actor) } : {}) };
    if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
    const response = await worker.fetch(new Request('http://portal.test/api'+path, { method, headers, body: body ? body instanceof FormData ? body : JSON.stringify(body) : undefined }), env);
    const data = response.headers.get('Content-Type')?.includes('application/json') ? await response.json() : await response.text();
    return { status: response.status, data, headers: response.headers };
  } };
}

export const shipment = (division = 'solar', reference = 'EIC-TEST') => ({ reference, division, customer: 'Local fixture', submissionDate: '2026-01-01', eta: '2026-03-02', status: 'booked', contents: [] });
export const order = (division = 'solar') => ({ division, customer: 'Local fixture', notes: 'Local order requirements', requestedDate: '2026-03-02' });
