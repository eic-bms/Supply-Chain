import { canViewFinance, normalizeFinance, publicFinance, visibleAuditEvents } from '../src/finance.js';
import { derivePassword } from './password.js';
import { dateOnly, calendarDaysBetween } from '../src/schedule.js';
import { DocumentLimitError } from './documents.js';
import { accessibleDivisions, divisionKeys } from '../src/access.js';
const DIVISIONS = new Set(divisionKeys);
const ROLES = new Set(["admin", "supply_manager", "sales"]);
const SHIPMENT_STATUSES = new Set(["booked", "in_transit", "customs", "arrived", "delivered", "exception"]);
const ORDER_STATUSES = new Set(["submitted", "reviewing", "accepted", "declined", "converted"]);
const SESSION_HOURS = 12;
const PBKDF2_ITERATIONS = 600000;
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const ALLOWED_FILE_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/csv",
  "text/plain",
  "image/jpeg",
  "image/png",
]);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/api" && !url.pathname.startsWith("/api/") && env.ASSETS) return env.ASSETS.fetch(request);
    const origin = request.headers.get("Origin");
    const allowedOrigins = parseOrigins(env.ALLOWED_ORIGINS);
    allowedOrigins.add(url.origin);
    const corsHeaders = origin && allowedOrigins.has(origin) ? {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Bootstrap-Secret",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin",
    } : { "Vary": "Origin" };

    if (request.method === "OPTIONS") {
      if (!origin || !allowedOrigins.has(origin)) return json({ error: "Origin not allowed" }, 403, corsHeaders);
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (origin && !allowedOrigins.has(origin)) return json({ error: "Origin not allowed" }, 403, corsHeaders);

    try {
      const path = url.pathname.replace(/\/+$/, "") || "/";
      if (path === "/api/health" && request.method === "GET") return json({ ok: true }, 200, corsHeaders);
      if (path === "/api/bootstrap" && request.method === "POST") return await bootstrap(request, env, corsHeaders);
      if (path === "/api/login" && request.method === "POST") return await login(request, env, corsHeaders);
      if (path === "/api/logout" && request.method === "POST") return await logout(request, env, corsHeaders);
      if (path === "/api/session" && request.method === "GET") {
        const auth = await requireUser(request, env);
        return json({ user: publicUser(auth.user) }, 200, corsHeaders);
      }
      if (path === "/api/shipments" && request.method === "GET") return await listShipments(request, env, corsHeaders);
      if (path === "/api/shipments" && request.method === "POST") return await createShipment(request, env, corsHeaders);
      const shipmentMatch = path.match(/^\/api\/shipments\/([^/]+)$/);
      if (shipmentMatch && request.method === "PATCH") return await updateShipment(request, env, decodeURIComponent(shipmentMatch[1]), corsHeaders);
      const uploadMatch = path.match(/^\/api\/shipments\/([^/]+)\/files$/);
      if (uploadMatch && request.method === "POST") return await uploadShipmentFile(request, env, decodeURIComponent(uploadMatch[1]), corsHeaders);
      const fileMatch = path.match(/^\/api\/files\/([^/]+)$/);
      if (fileMatch && request.method === "GET") return await downloadFile(request, env, decodeURIComponent(fileMatch[1]), corsHeaders);
      if (path === "/api/orders" && request.method === "GET") return await listOrders(request, env, corsHeaders);
      if (path === "/api/orders" && request.method === "POST") return await createOrder(request, env, corsHeaders);
      const orderMatch = path.match(/^\/api\/orders\/([^/]+)$/);
      if (orderMatch && request.method === "PATCH") return await updateOrder(request, env, decodeURIComponent(orderMatch[1]), corsHeaders);
      if (path === "/api/update-requests" && request.method === "GET") return await listUpdateRequests(request, env, corsHeaders);
      if (path === "/api/update-requests" && request.method === "POST") return await createUpdateRequest(request, env, corsHeaders);
      const updateRequestMatch = path.match(/^\/api\/update-requests\/([^/]+)$/);
      if (updateRequestMatch && request.method === "PATCH") return await answerUpdateRequest(request, env, decodeURIComponent(updateRequestMatch[1]), corsHeaders);
      if (path === "/api/users" && request.method === "GET") return await listUsers(request, env, corsHeaders);
      if (path === "/api/users" && request.method === "POST") return await createUser(request, env, corsHeaders);
      const userMatch = path.match(/^\/api\/users\/([^/]+)$/);
      if (userMatch && request.method === "PATCH") return await updateUser(request, env, decodeURIComponent(userMatch[1]), corsHeaders);
      return json({ error: "Not found" }, 404, corsHeaders);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status, corsHeaders);
      if (error instanceof DocumentLimitError) return json({ error: error.message }, 507, corsHeaders);
      // Never log credentials or request bodies. Runtime logs retain only a route-level marker.
      if (String(error.message).includes("UNIQUE constraint failed: update_requests")) return json({ error: "An update request is already open for this item" }, 409, corsHeaders);
      if (String(error.message).includes("UNIQUE constraint failed")) return json({ error: "This reference or username already exists" }, 409, corsHeaders);
      console.error("supply-chain-api: internal request failure");
      return json({ error: "Internal server error" }, 500, corsHeaders);
    }
  },
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function parseOrigins(value) {
  return new Set(String(value || "").split(",").map((item) => item.trim()).filter(Boolean));
}

function json(value, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders },
  });
}

function now() { return new Date().toISOString(); }
function id() { return crypto.randomUUID(); }

function safeString(value, max = 240, required = false) {
  if (value === undefined || value === null || value === "") {
    if (required) throw new HttpError(400, "Invalid request data");
    return "";
  }
  if (typeof value !== "string") {
    throw new HttpError(400, "Invalid request data");
  }
  const cleaned = value.trim();
  if ((required && !cleaned) || cleaned.length > max) throw new HttpError(400, "Invalid request data");
  return cleaned;
}

function passwordValue(value) {
  if (typeof value !== "string" || value.length < 1 || value.length > 256) throw new HttpError(400, "Invalid password");
  return value;
}

function nullableString(value, max = 120) {
  if (value === null || value === undefined || value === "") return null;
  return safeString(value, max, true);
}

function divisionValue(value) {
  if (!DIVISIONS.has(value)) throw new HttpError(400, "Invalid division");
  return value;
}

function userRole(user, division) {
  return accessibleDivisions(user).includes(division);
}

function divisionFilter(user, column = 'division') {
  if (user.role !== 'sales' || user.all_divisions === 1) return { clause: '', values: [] };
  const values = accessibleDivisions(user);
  return { clause: ' WHERE '+column+' IN ('+(values.map(()=>'?').join(',')||'NULL')+')', values };
}

function publicUser(user) {
  return { id: user.id, username: user.username, name: user.name, role: user.role, division: user.all_divisions === 1 ? null : user.division, divisions: accessibleDivisions(user), allDivisions: user.all_divisions === 1, canViewFinance: canViewFinance(user) };
}

function userFromRow(row) {
  return row ? {
    id: row.id, username: row.username, name: row.name, role: row.role, division: row.division,
    password_salt: row.password_salt, password_hash: row.password_hash,
    password_iterations: row.password_iterations, disabled: row.disabled, all_divisions: row.all_divisions || 0, can_view_finance: row.can_view_finance || 0, divisions_json: row.divisions_json,
  } : null;
}

async function readJson(request) {
  const bytes = await readLimited(request, 1024 * 1024);
  try {
    const body = JSON.parse(new TextDecoder().decode(bytes));
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body;
  } catch { throw new HttpError(400, "Invalid JSON body"); }
}

async function readLimited(request, limit) {
  if (Number(request.headers.get("Content-Length") || "0") > limit) throw new HttpError(413, "Request too large");
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks = []; let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); throw new HttpError(413, "Request too large"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

function toHex(bytes) { return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join(""); }
function fromHex(value) {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) throw new HttpError(401, "Authentication required");
  return Uint8Array.from(value.match(/.{2}/g), (part) => parseInt(part, 16));
}
async function sha256(value) { return toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))); }
function randomToken(bytes = 32) {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  return toHex(data);
}

async function passwordDigest(password, saltHex, iterations = PBKDF2_ITERATIONS) {
  return toHex(await derivePassword(password, fromHex(saltHex), iterations));
}
async function hashPassword(password) {
  const salt = randomToken(16);
  return { salt, hash: await passwordDigest(password, salt), iterations: PBKDF2_ITERATIONS };
}
function equalText(a, b) {
  const left = new TextEncoder().encode(String(a));
  const right = new TextEncoder().encode(String(b));
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) diff |= (left[i] || 0) ^ (right[i] || 0);
  return diff === 0;
}

async function bootstrap(request, env, headers) {
  if (!env.BOOTSTRAP_SECRET) throw new HttpError(503, "Initial setup is not enabled");
  const suppliedSecret = request.headers.get("X-Bootstrap-Secret") || "";
  if (!equalText(suppliedSecret, env.BOOTSTRAP_SECRET)) throw new HttpError(403, "Bootstrap authorization failed");
  const body = await readJson(request);
  const username = safeString(body.username, 80, true);
  const name = safeString(body.name, 120, true);
  const password = passwordValue(body.password);
  if (password.length < 8) throw new HttpError(400, "Password must be at least 8 characters");
  const existing = await env.DB.prepare("SELECT id FROM users LIMIT 1").first();
  if (existing) throw new HttpError(409, "Initial administrator already exists");
  const cred = await hashPassword(password);
  const createdAt = now();
  const result = await env.DB.prepare(
    "INSERT INTO users (id, username, name, role, division, password_salt, password_hash, password_iterations, created_at, updated_at) SELECT ?, ?, ?, 'admin', NULL, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users)",
  ).bind(id(), username, name, cred.salt, cred.hash, cred.iterations, createdAt, createdAt).run();
  if (!result.meta?.changes) throw new HttpError(409, "Initial administrator already exists");
  return json({ ok: true }, 201, headers);
}

async function rateLimitKey(request, username) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  return sha256(username.toLowerCase() + "|" + ip);
}

async function login(request, env, headers) {
  const body = await readJson(request);
  const username = safeString(body.username, 80, true);
  const password = passwordValue(body.password);
  const key = await rateLimitKey(request, username);
  const attempt = await env.DB.prepare("SELECT failures, window_started_at, blocked_until FROM login_attempts WHERE key_hash = ?").bind(key).first();
  const timestamp = Date.now();
  if (attempt?.blocked_until && Date.parse(attempt.blocked_until) > timestamp) throw new HttpError(429, "Too many login attempts. Try again later.");
  const row = await env.DB.prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE").bind(username).first();
  const user = userFromRow(row);
  const salt = user?.password_salt || "00000000000000000000000000000000";
  const expected = user?.password_hash || "0000000000000000000000000000000000000000000000000000000000000000";
  const computed = await passwordDigest(password, salt, user?.password_iterations || PBKDF2_ITERATIONS);
  if (!user || user.disabled || !equalText(computed, expected)) {
    const sameWindow = attempt && timestamp - Date.parse(attempt.window_started_at) < 15 * 60 * 1000;
    const failures = sameWindow ? Number(attempt.failures) + 1 : 1;
    const blockedUntil = failures >= 8 ? new Date(timestamp + 15 * 60 * 1000).toISOString() : null;
    await env.DB.prepare("INSERT INTO login_attempts (key_hash, failures, window_started_at, blocked_until) VALUES (?, ?, ?, ?) ON CONFLICT(key_hash) DO UPDATE SET failures=excluded.failures, window_started_at=excluded.window_started_at, blocked_until=excluded.blocked_until")
      .bind(key, failures, sameWindow ? attempt.window_started_at : now(), blockedUntil).run();
    throw new HttpError(401, "Invalid username or password");
  }
  await env.DB.prepare("DELETE FROM login_attempts WHERE key_hash = ?").bind(key).run();
  const token = randomToken();
  const expiresAt = new Date(timestamp + SESSION_HOURS * 60 * 60 * 1000).toISOString();
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").bind(await sha256(token), user.id, expiresAt, now()).run();
  return json({ token, user: publicUser(user), expiresAt }, 200, headers);
}

async function requireUser(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer ([0-9a-f]{64})$/i);
  if (!match) throw new HttpError(401, "Authentication required");
  const hash = await sha256(match[1]);
  const row = await env.DB.prepare("SELECT s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?").bind(hash).first();
  if (!row || Date.parse(row.expires_at) <= Date.now() || row.disabled) {
    if (row) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(hash).run();
    throw new HttpError(401, "Authentication required");
  }
  return { tokenHash: hash, user: userFromRow(row) };
}

async function logout(request, env, headers) {
  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer ([0-9a-f]{64})$/i);
  if (match) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(match[1])).run();
  return json({ ok: true }, 200, headers);
}

function requireRole(user, roles) {
  if (!roles.includes(user.role)) throw new HttpError(403, "Access denied");
}

async function shipmentDetails(env, rows, viewer) {
  const shipments = [];
  for (const row of rows) {
    const [eventRows, fileRows] = await Promise.all([
      env.DB.prepare("SELECT e.id, e.kind, e.summary, e.changes_json, e.created_at, u.id AS actor_id, u.name AS actor_name FROM shipment_events e JOIN users u ON u.id = e.actor_id WHERE e.shipment_id = ? ORDER BY e.created_at DESC").bind(row.id).all(),
      env.DB.prepare("SELECT id, file_name, content_type, byte_size, uploaded_by, created_at, finance_only FROM attachments WHERE shipment_id = ? ORDER BY created_at DESC").bind(row.id).all(),
    ]);
    shipments.push({
      id: row.id, reference: row.reference, division: row.division, customer: row.customer,
      supplier: row.supplier, ...(canViewFinance(viewer)?{finance:publicFinance(parseJson(row.finance_json,{}))}:{}), origin: row.origin, destination: row.destination, carrier: row.carrier,
      containerNo: row.container_no, billOfLading: row.bill_of_lading, eta: row.eta,
      status: row.status, location: row.location, notes: row.notes, contents: parseJson(row.contents_json, []),
      createdAt: row.created_at, updatedAt: row.updated_at, submissionDate: row.submission_date,
      events: visibleAuditEvents((eventRows.results || []).map((event) => ({
        id: event.id, kind: event.kind, summary: event.summary, changes: parseJson(event.changes_json, {}),
        createdAt: event.created_at, actor: { id: event.actor_id, name: event.actor_name },
      })),canViewFinance(viewer)),
      files: (fileRows.results || []).filter(file=>!file.finance_only||canViewFinance(viewer)).map((file) => ({
        id: file.id, name: file.file_name, contentType: file.content_type, size: file.byte_size,
        uploadedBy: file.uploaded_by, createdAt: file.created_at, financeOnly: Boolean(file.finance_only),
      })),
    });
  }
  return shipments;
}

function parseJson(value, fallback) { try { return JSON.parse(value); } catch { return fallback; } }

function shipmentAuditFields(shipment) {
  const names = { container_no: 'containerNo', bill_of_lading: 'billOfLading', contents_json: 'contents', submission_date: 'submissionDate', finance_json:'finance' };
  return Object.fromEntries(Object.entries(shipment).map(([key, value]) => [names[key] || key, key === 'finance_json' ? publicFinance(parseJson(value,{})) : key === 'contents_json' ? parseJson(value, []) : value]));
}

async function orderEvents(env, orderId) {
  const result = await env.DB.prepare('SELECT e.id, e.kind, e.summary, e.changes_json, e.created_at, u.name AS actor_name FROM order_events e JOIN users u ON u.id = e.actor_id WHERE e.order_id = ? ORDER BY e.created_at DESC').bind(orderId).all();
  return (result.results || []).map(row => ({ id: row.id, kind: row.kind, summary: row.summary, changes: parseJson(row.changes_json, {}), createdAt: row.created_at, actor: { name: row.actor_name } }));
}

async function updateOrder(request, env, orderId, headers) {
  const { user } = await requireUser(request, env);
  requireRole(user, ['admin', 'supply_manager']);
  const row = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
  if (!row) throw new HttpError(404, 'Sales request not found');
  const body = await readJson(request);
  if (!ORDER_STATUSES.has(body.status)) throw new HttpError(400, 'Invalid sales request status');
  if (body.previousStatus !== undefined && body.previousStatus !== row.status) throw new HttpError(409, 'The request changed. Refresh before updating it');
  if (Object.keys(body).some(key => !['status', 'previousStatus', 'note'].includes(key))) throw new HttpError(400, 'Unsupported request field');
  if (row.status === body.status) return json({ ok: true }, 200, headers);
  const note = safeString(body.note || '', 1000);
  const timestamp = now();
  const results = await env.DB.batch([
    env.DB.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND status = ?').bind(body.status, timestamp, orderId, row.status),
    env.DB.prepare("INSERT INTO order_events (id, order_id, actor_id, kind, summary, changes_json, created_at) SELECT ?, ?, ?, 'status_changed', 'Sales request status changed', ?, ? WHERE changes() = 1")
      .bind(id(), orderId, user.id, JSON.stringify({ before: { status: row.status }, after: { status: body.status }, ...(note ? { reason: note } : {}) }), timestamp),
  ]);
  if (!results[0].meta?.changes) throw new HttpError(409, 'The request changed. Refresh before updating it');
  return json({ ok: true }, 200, headers);
}

const UPDATE_REQUEST_SELECT = `SELECT r.*, COALESCE(s.division, o.division) AS division,
  COALESCE(s.reference, o.reference) AS reference, creator.name AS requester_name, responder.name AS responder_name
  FROM update_requests r LEFT JOIN shipments s ON s.id = r.shipment_id LEFT JOIN orders o ON o.id = r.order_id
  JOIN users creator ON creator.id = r.requested_by LEFT JOIN users responder ON responder.id = r.answered_by`;

async function listUpdateRequests(request, env, headers) {
  const { user } = await requireUser(request, env);
  const scope = divisionFilter(user, 'COALESCE(s.division, o.division)');
  const query = UPDATE_REQUEST_SELECT + scope.clause + " ORDER BY CASE WHEN r.status = 'open' THEN 0 ELSE 1 END, r.created_at DESC";
  const result = await env.DB.prepare(query).bind(...scope.values).all();
  return json({ requests: (result.results || []).map(row => ({
    id: row.id, targetType: row.shipment_id ? 'shipment' : 'order', targetId: row.shipment_id || row.order_id,
    division: row.division, reference: row.reference, message: row.message, status: row.status, response: row.response,
    requestedBy: { id: row.requested_by, name: row.requester_name }, answeredBy: row.answered_by ? { id: row.answered_by, name: row.responder_name } : null,
    createdAt: row.created_at, updatedAt: row.updated_at, answeredAt: row.answered_at,
  })) }, 200, headers);
}

async function createUpdateRequest(request, env, headers) {
  const { user } = await requireUser(request, env);
  requireRole(user, ['admin', 'sales']);
  const body = await readJson(request);
  if (!['shipment', 'order'].includes(body.targetType)) throw new HttpError(400, 'Invalid update target');
  const targetId = safeString(body.targetId, 100, true), message = safeString(body.message, 1000, true);
  const shipment = body.targetType === 'shipment', table = shipment ? 'shipments' : 'orders', column = shipment ? 'shipment_id' : 'order_id';
  const target = await env.DB.prepare('SELECT id, division FROM ' + table + ' WHERE id = ?').bind(targetId).first();
  if (!target) throw new HttpError(404, 'Update target not found');
  if (!userRole(user, target.division)) throw new HttpError(403, 'Access denied');
  const pending = await env.DB.prepare("SELECT id FROM update_requests WHERE requested_by = ? AND " + column + " = ? AND status = 'open'").bind(user.id, targetId).first();
  if (pending) throw new HttpError(409, 'An update request is already open for this item');
  const requestId = id(), timestamp = now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO update_requests (id, shipment_id, order_id, requested_by, message, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(requestId, shipment ? targetId : null, shipment ? null : targetId, user.id, message, timestamp, timestamp),
    env.DB.prepare('INSERT INTO ' + (shipment ? 'shipment_events' : 'order_events') + ' (id, ' + column + ", actor_id, kind, summary, changes_json, created_at) VALUES (?, ?, ?, 'update_requested', 'Status update requested', ?, ?)")
      .bind(id(), targetId, user.id, JSON.stringify({ requestId, message }), timestamp),
  ]);
  return json({ id: requestId }, 201, headers);
}

async function answerUpdateRequest(request, env, requestId, headers) {
  const { user } = await requireUser(request, env);
  requireRole(user, ['admin', 'supply_manager']);
  const row = await env.DB.prepare('SELECT * FROM update_requests WHERE id = ?').bind(requestId).first();
  if (!row) throw new HttpError(404, 'Update request not found');
  if (row.status !== 'open') throw new HttpError(409, 'This update request has already been answered');
  const body = await readJson(request), response = safeString(body.response, 2000, true), timestamp = now();
  const shipment = Boolean(row.shipment_id), column = shipment ? 'shipment_id' : 'order_id';
  const results = await env.DB.batch([
    env.DB.prepare("UPDATE update_requests SET status = 'answered', response = ?, answered_by = ?, answered_at = ?, updated_at = ? WHERE id = ? AND status = 'open'")
      .bind(response, user.id, timestamp, timestamp, requestId),
    env.DB.prepare('INSERT INTO ' + (shipment ? 'shipment_events' : 'order_events') + ' (id, ' + column + ", actor_id, kind, summary, changes_json, created_at) SELECT ?, ?, ?, 'update_answered', 'Status update answered', ?, ? WHERE changes() = 1")
      .bind(id(), row.shipment_id || row.order_id, user.id, JSON.stringify({ requestId, response }), timestamp),
  ]);
  if (!results[0].meta?.changes) throw new HttpError(409, 'This update request has already been answered');
  return json({ ok: true }, 200, headers);
}

async function listShipments(request, env, headers) {
  const { user } = await requireUser(request, env);
  const scope = divisionFilter(user);
  const result = await env.DB.prepare('SELECT * FROM shipments'+scope.clause+' ORDER BY updated_at DESC').bind(...scope.values).all();
  return json({ shipments: await shipmentDetails(env, result.results || [], user) }, 200, headers);
}

function shipmentInput(input, partial = false, previousFinance = {}) {
  const map = {
    reference: ["reference", 100], customer: ["customer", 200], supplier: ["supplier", 200], origin: ["origin", 200], destination: ["destination", 200],
    carrier: ["carrier", 200], containerNo: ["container_no", 120], billOfLading: ["bill_of_lading", 120],
    notes: ["notes", 4000], location: ["location", 200],
  };
  const result = {};
  for (const [clientKey, [column, limit]] of Object.entries(map)) {
    if (!partial || Object.hasOwn(input, clientKey)) result[column] = safeString(input[clientKey] ?? "", limit, clientKey === "reference");
  }
  if (!partial || Object.hasOwn(input, 'finance')) {
    try { result.finance_json = JSON.stringify(normalizeFinance(input.finance, previousFinance)); }
    catch (error) { throw new HttpError(400, error.message); }
  }
  if (!partial || Object.hasOwn(input, "division")) result.division = divisionValue(input.division);
  if (!partial || Object.hasOwn(input, "eta")) {
    const eta = dateOnly(input.eta);
    if (!eta) throw new HttpError(400, "Expected arrival date is required and must be valid");
    result.eta = eta;
  }
  if (!partial || Object.hasOwn(input, "submissionDate")) {
    const submissionDate = dateOnly(input.submissionDate);
    if (!submissionDate) throw new HttpError(400, "Order submission date is required and must be valid");
    result.submission_date = submissionDate;
  }
  if (!partial || Object.hasOwn(input, "status")) {
    const status = input.status ?? "booked";
    if (!SHIPMENT_STATUSES.has(status)) throw new HttpError(400, "Invalid shipment status");
    result.status = status;
  }
  if (!partial || Object.hasOwn(input, "contents")) {
    if (input.contents !== undefined && (!Array.isArray(input.contents) || JSON.stringify(input.contents).length > 20000)) throw new HttpError(400, "Invalid shipment contents");
    result.contents_json = JSON.stringify(input.contents ?? []);
  }
  return result;
}

async function createShipment(request, env, headers) {
  const { user } = await requireUser(request, env);
  requireRole(user, ["admin", "supply_manager"]);
  const body = await readJson(request);
  const input = body?.shipment;
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new HttpError(400, "Shipment is required");
  if (Object.hasOwn(input,"finance") && !canViewFinance(user)) throw new HttpError(403,"Financial access is required");
  const shipment = shipmentInput(input);
  if (calendarDaysBetween(shipment.submission_date, shipment.eta) < 0) throw new HttpError(400, "Expected arrival cannot precede the submission date");
  const shipmentId = id();
  const timestamp = now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO shipments (id, division, reference, customer, origin, destination, carrier, container_no, bill_of_lading, eta, status, notes, contents_json, created_by, created_at, updated_at, location, submission_date, supplier, finance_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(shipmentId, shipment.division, shipment.reference, shipment.customer, shipment.origin, shipment.destination, shipment.carrier, shipment.container_no, shipment.bill_of_lading, shipment.eta, shipment.status, shipment.notes, shipment.contents_json, user.id, timestamp, timestamp, shipment.location, shipment.submission_date, shipment.supplier, shipment.finance_json),
    env.DB.prepare("INSERT INTO shipment_events (id, shipment_id, actor_id, kind, summary, changes_json, created_at) VALUES (?, ?, ?, 'created', ?, ?, ?)")
      .bind(id(), shipmentId, user.id, "Shipment created", JSON.stringify({ after: shipmentAuditFields(shipment) }), timestamp),
  ]);
  const row = await env.DB.prepare("SELECT * FROM shipments WHERE id = ?").bind(shipmentId).first();
  return json({ shipment: (await shipmentDetails(env, [row], user))[0] }, 201, headers);
}

async function updateShipment(request, env, shipmentId, headers) {
  const { user } = await requireUser(request, env);
  requireRole(user, ["admin", "supply_manager"]);
  const row = await env.DB.prepare("SELECT * FROM shipments WHERE id = ?").bind(shipmentId).first();
  if (!row) throw new HttpError(404, "Shipment not found");
  const body = await readJson(request);
  const changes = body?.changes;
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) throw new HttpError(400, "Changes are required");
  const permitted = new Set(["reference", "division", "customer", "origin", "destination", "carrier", "containerNo", "billOfLading", "eta", "status", "location", "notes", "contents", "submissionDate", "supplier", "finance"]);
  if (Object.keys(changes).some((key) => !permitted.has(key))) throw new HttpError(400, "Unsupported shipment field");
  if (Object.hasOwn(changes,"finance") && !canViewFinance(user)) throw new HttpError(403,"Financial access is required");
  const normalized = shipmentInput(changes, true, parseJson(row.finance_json,{}));
  const financeChanged = Object.hasOwn(normalized,"finance_json") && JSON.stringify(publicFinance(parseJson(normalized.finance_json,{}))) !== JSON.stringify(publicFinance(parseJson(row.finance_json,{})));
  if (!Object.keys(normalized).length) throw new HttpError(400, "No shipment changes supplied");
  const hasScheduleChange = Object.hasOwn(normalized, 'eta') || Object.hasOwn(normalized, 'submission_date');
  const nextEta = normalized.eta ?? row.eta, nextSubmission = normalized.submission_date ?? row.submission_date;
  if (hasScheduleChange && calendarDaysBetween(nextSubmission, nextEta) < 0) throw new HttpError(400, 'Expected arrival cannot precede the submission date');
  const rescheduled = hasScheduleChange && (dateOnly(nextEta) !== dateOnly(row.eta) || nextSubmission !== row.submission_date);
  const delayReason = rescheduled ? safeString(body.delayReason, 1000, true) : '';
  const before = {};
  const after = {};
  for (const [column, value] of Object.entries(normalized)) {
    const publicKey = column === "finance_json" ? "finance" : column === "submission_date" ? "submissionDate" : column === "container_no" ? "containerNo" : column === "bill_of_lading" ? "billOfLading" : column === "contents_json" ? "contents" : column;
    before[publicKey] = column === "finance_json" ? publicFinance(parseJson(row[column],{})) : column === "contents_json" ? parseJson(row[column], []) : row[column];
    after[publicKey] = column === "finance_json" ? publicFinance(parseJson(value,{})) : column === "contents_json" ? parseJson(value, []) : value;
  }
  const sets = Object.keys(normalized).map((column) => column + " = ?");
  const timestamp = now();
  sets.push("updated_at = ?");
  const values = [...Object.values(normalized), timestamp, shipmentId];
  const note = body.note === undefined ? "Shipment updated" : safeString(body.note, 500, true);
  await env.DB.batch([
    env.DB.prepare("UPDATE shipments SET " + sets.join(", ") + " WHERE id = ?").bind(...values),
    env.DB.prepare("INSERT INTO shipment_events (id, shipment_id, actor_id, kind, summary, changes_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(id(), shipmentId, user.id, rescheduled ? 'rescheduled' : financeChanged ? 'finance_updated' : 'updated', rescheduled ? 'Expected arrival changed' : financeChanged ? 'Shipment financial details updated' : note, JSON.stringify({ before, after, ...(rescheduled ? { reason: delayReason } : {}), ...(note!=="Shipment updated"?financeChanged?{financeNote:note}:{note}:{}) }), timestamp),
  ]);
  const updated = await env.DB.prepare("SELECT * FROM shipments WHERE id = ?").bind(shipmentId).first();
  return json({ shipment: (await shipmentDetails(env, [updated], user))[0] }, 200, headers);
}

async function listOrders(request, env, headers) {
  const { user } = await requireUser(request, env);
  const scope = divisionFilter(user, 'o.division');
  const result = await env.DB.prepare('SELECT o.*, u.name AS submitter_name FROM orders o JOIN users u ON u.id=o.submitted_by'+scope.clause+' ORDER BY o.created_at DESC').bind(...scope.values).all();
  const orders = await Promise.all((result.results || []).map(async (row) => ({
    ...parseJson(row.payload_json, {}), id: row.id, reference: row.reference, division: row.division,
    status: row.status, submittedBy: { id: row.submitted_by, name: row.submitter_name },
    createdAt: row.created_at, updatedAt: row.updated_at, events: await orderEvents(env, row.id),
  })));
  return json({ orders }, 200, headers);
}

async function createOrder(request, env, headers) {
  const { user } = await requireUser(request, env);
  requireRole(user, ["admin", "sales"]);
  const body = await readJson(request);
  const order = body?.order;
  if (!order || typeof order !== "object" || Array.isArray(order)) throw new HttpError(400, "Order is required");
  const division = divisionValue(order.division || user.division);
  if (!userRole(user, division)) throw new HttpError(403, "Access denied");
  const payload = structuredClone(order);
  payload.customer = safeString(order.customer, 200, true);
  payload.notes = safeString(order.notes, 4000, true);
  payload.requestedDate = dateOnly(order.requestedDate);
  if (!payload.requestedDate) throw new HttpError(400, "Requested delivery date is required");
  delete payload.password;
  for (const key of ["id", "status", "submittedBy", "createdAt", "updatedAt"]) delete payload[key];
  if (JSON.stringify(payload).length > 40000) throw new HttpError(413, "Order is too large");
  const orderId = id();
  const timestamp = now();
  const reference = safeString(order.reference || ("ORD-" + orderId.slice(0, 8).toUpperCase()), 100, true);
  const status = "submitted";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO orders (id, division, reference, status, submitted_by, payload_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(orderId, division, reference, status, user.id, JSON.stringify(payload), timestamp, timestamp),
    env.DB.prepare("INSERT INTO order_events (id, order_id, actor_id, kind, summary, changes_json, created_at) VALUES (?, ?, ?, 'created', 'Sales request submitted', ?, ?)")
      .bind(id(), orderId, user.id, JSON.stringify({ after: { ...payload, division, status } }), timestamp),
  ]);
  return json({ order: { ...payload, id: orderId, reference, division, status, submittedBy: { id: user.id, name: user.name }, createdAt: timestamp, updatedAt: timestamp } }, 201, headers);
}

async function listUsers(request, env, headers) {
  const { user } = await requireUser(request, env);
  requireRole(user, ["admin"]);
  const result = await env.DB.prepare("SELECT id, username, name, role, division, divisions_json, all_divisions, can_view_finance, disabled, created_at, updated_at FROM users ORDER BY name COLLATE NOCASE").all();
  return json({ users: (result.results || []).map((row) => ({ ...publicUser(row), disabled: Boolean(row.disabled), createdAt: row.created_at, updatedAt: row.updated_at })) }, 200, headers);
}

function validateUserData(input, partial = false, existing = null) {
  const data = {};
  if (!partial || Object.hasOwn(input, 'username')) data.username = safeString(input.username, 80, true);
  if (!partial || Object.hasOwn(input, 'name')) data.name = safeString(input.name, 120, true);
  if (!partial || Object.hasOwn(input, 'role')) {
    if (!ROLES.has(input.role)) throw new HttpError(400, 'Invalid role');
    if (input.role === 'admin' && existing?.role !== 'admin') throw new HttpError(400, 'The super admin account is reserved for initial setup');
    data.role = input.role;
  }
  if (Object.hasOwn(input, 'allDivisions') && typeof input.allDivisions !== 'boolean') throw new HttpError(400, 'Invalid division access');
  const hasSelected = Object.hasOwn(input, 'divisions');
  if (hasSelected && (!Array.isArray(input.divisions) || input.divisions.length > DIVISIONS.size || input.divisions.some(value=>!DIVISIONS.has(value)) || new Set(input.divisions).size !== input.divisions.length)) throw new HttpError(400, 'Invalid selected divisions');
  const targetRole = input.role || existing?.role;
  if (!partial || ['role','division','divisions','allDivisions'].some(key => Object.hasOwn(input,key))) {
    if (targetRole === 'sales') {
      const hasLegacy = Object.hasOwn(input,'division');
      const all = input.allDivisions ?? (input.division === 'all' ? true : hasSelected || hasLegacy ? false : existing?.all_divisions === 1);
      const selected = hasSelected ? input.divisions : hasLegacy && input.division !== 'all' && input.division !== null ? [divisionValue(input.division)] : existing?.role === 'sales' ? (existing.all_divisions === 1 ? [existing.division] : accessibleDivisions(existing)) : [];
      const ordered = divisionKeys.filter(value=>selected.includes(value));
      if (!all && !ordered.length) throw new HttpError(400, 'Select at least one division');
      if (!all && hasSelected && input.division && !ordered.includes(input.division)) throw new HttpError(400, 'Conflicting division access');
      data.all_divisions = all ? 1 : 0;
      // Keep the legacy column valid for existing clients and schema constraints.
      data.division = all ? existing?.division || 'solar' : ordered[0];
      data.divisions_json = JSON.stringify(all ? [] : ordered);
    } else { data.division = null; data.all_divisions = 0; data.divisions_json = '[]'; }
  }
  if (Object.hasOwn(input,'canViewFinance')) {
    if (typeof input.canViewFinance !== 'boolean') throw new HttpError(400,'Invalid financial permission');
    data.can_view_finance = input.canViewFinance ? 1 : 0;
  } else if (!partial || (Object.hasOwn(input,'role') && input.role !== existing?.role)) data.can_view_finance = 0;
  if (partial && Object.hasOwn(input, 'disabled')) {
    if (typeof input.disabled !== 'boolean') throw new HttpError(400, 'Invalid disabled value');
    data.disabled = input.disabled ? 1 : 0;
  }
  return data;
}

async function createUser(request, env, headers) {
  const { user } = await requireUser(request, env);
  requireRole(user, ["admin"]);
  const body = await readJson(request);
  const input = body?.user;
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new HttpError(400, "User is required");
  const data = validateUserData(input);
  const password = passwordValue(input.password);
  if (password.length < 8) throw new HttpError(400, "Password must be at least 8 characters");
  const credential = await hashPassword(password);
  const timestamp = now();
  const userId = id();
  await env.DB.prepare("INSERT INTO users (id, username, name, role, division, password_salt, password_hash, password_iterations, created_at, updated_at, all_divisions, can_view_finance, divisions_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(userId, data.username, data.name, data.role, data.division, credential.salt, credential.hash, credential.iterations, timestamp, timestamp, data.all_divisions, data.can_view_finance, data.divisions_json).run();
  return json({ user: { ...publicUser({ id: userId, ...data }), disabled: false, createdAt: timestamp, updatedAt: timestamp } }, 201, headers);
}

async function updateUser(request, env, userId, headers) {
  const { user } = await requireUser(request, env);
  requireRole(user, ["admin"]);
  const current = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(userId).first();
  if (!current) throw new HttpError(404, "User not found");
  const body = await readJson(request);
  const changes = body?.changes;
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) throw new HttpError(400, "Changes are required");
  if (userId === user.id && Object.keys(changes).some((key) => key !== "password")) throw new HttpError(400, "You can only change your own password here");
  const allowed = new Set(["username", "name", "role", "division", "divisions", "allDivisions", "canViewFinance", "disabled", "password"]);
  if (Object.keys(changes).some((key) => !allowed.has(key))) throw new HttpError(400, "Unsupported user field");
  const data = validateUserData(changes, true, current);
  const nextRole = data.role || current.role;
  const nextDivision = Object.hasOwn(data, "division") ? data.division : current.division;
  if (nextRole === "sales" && !nextDivision) throw new HttpError(400, "Sales users need a division");
  if (nextRole !== "sales" && nextDivision !== null) data.division = null;
  const password = changes.password === undefined ? null : passwordValue(changes.password);
  if (password !== null && password.length < 8) throw new HttpError(400, "Password must be at least 8 characters");
  const assignments = [];
  const values = [];
  for (const [column, value] of Object.entries(data)) { assignments.push(column + " = ?"); values.push(value); }
  if (password !== null) {
    const credential = await hashPassword(password);
    assignments.push("password_salt = ?", "password_hash = ?", "password_iterations = ?");
    values.push(credential.salt, credential.hash, credential.iterations);
  }
  if (!assignments.length) throw new HttpError(400, "No user changes supplied");
  assignments.push("updated_at = ?"); values.push(now(), userId);
  await env.DB.prepare("UPDATE users SET " + assignments.join(", ") + " WHERE id = ?").bind(...values).run();
  if (password !== null || data.disabled === 1) await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId).run();
  const updated = await env.DB.prepare("SELECT id, username, name, role, division, divisions_json, all_divisions, can_view_finance, disabled, created_at, updated_at FROM users WHERE id = ?").bind(userId).first();
  return json({ user: { ...publicUser(updated), disabled: Boolean(updated.disabled), createdAt: updated.created_at, updatedAt: updated.updated_at } }, 200, headers);
}

function safeFileName(name) {
  const cleaned = String(name || "attachment").replace(/[\\/\r\n\0]/g, "_").replace(/[\u0000-\u001f]/g, "_").slice(0, 180);
  return cleaned || "attachment";
}

async function uploadShipmentFile(request, env, shipmentId, headers) {
  const { user } = await requireUser(request, env);
  const shipment = await env.DB.prepare("SELECT id, division FROM shipments WHERE id = ?").bind(shipmentId).first();
  if (!shipment) throw new HttpError(404, "Shipment not found");
  if (!userRole(user, shipment.division)) throw new HttpError(403, "Access denied");
  if (user.role === "sales") throw new HttpError(403, "Sales users cannot upload shipment files");
  const declaredLength = Number(request.headers.get("Content-Length") || "0");
  if (declaredLength > MAX_UPLOAD_BYTES + 64 * 1024) throw new HttpError(413, "File exceeds the 15 MB limit");
  let form;
  const bytes = await readLimited(request, MAX_UPLOAD_BYTES + 64 * 1024);
  try { form = await new Response(bytes, { headers: { "Content-Type": request.headers.get("Content-Type") || "" } }).formData(); } catch { throw new HttpError(400, "Multipart file upload is required"); }
  const financeFlag = form.get("financeOnly");
  if (financeFlag !== null && !["true","false"].includes(String(financeFlag))) throw new HttpError(400,"Invalid financial document flag");
  const financeOnly = financeFlag === "true";
  if (financeOnly && !canViewFinance(user)) throw new HttpError(403,"Financial access is required");
  const file = form.get("file");
  if (!file || typeof file.arrayBuffer !== "function") throw new HttpError(400, "File is required");
  if (file.size < 1 || file.size > MAX_UPLOAD_BYTES) throw new HttpError(413, "File must be between 1 byte and 15 MB");
  const contentType = String(file.type || "application/octet-stream").toLowerCase();
  if (!ALLOWED_FILE_TYPES.has(contentType)) throw new HttpError(415, "File type is not supported");
  const fileId = id();
  const objectKey = shipmentId + "/" + fileId;
  const fileName = safeFileName(file.name);
  const timestamp = now();
  await env.FILES.put(objectKey, await file.arrayBuffer(), { httpMetadata: { contentType } });
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO attachments (id, shipment_id, object_key, file_name, content_type, byte_size, uploaded_by, created_at, finance_only) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(fileId, shipmentId, objectKey, fileName, contentType, file.size, user.id, timestamp, financeOnly ? 1 : 0),
      env.DB.prepare("INSERT INTO shipment_events (id, shipment_id, actor_id, kind, summary, changes_json, created_at) VALUES (?, ?, ?, 'file_added', ?, ?, ?)")
        .bind(id(), shipmentId, user.id, "Shipment file added", JSON.stringify({ fileName, size: file.size, contentType, financeOnly }), timestamp),
    ]);
  } catch (error) {
    await env.FILES.delete(objectKey);
    throw error;
  }
  const metadata = { id: fileId, name: fileName, contentType, size: file.size, uploadedBy: user.id, createdAt: timestamp, financeOnly };
  return json({ file: metadata }, 201, headers);
}

async function downloadFile(request, env, fileId, headers) {
  const { user } = await requireUser(request, env);
  const row = await env.DB.prepare("SELECT a.*, s.division FROM attachments a JOIN shipments s ON s.id = a.shipment_id WHERE a.id = ?").bind(fileId).first();
  if (!row) throw new HttpError(404, "File not found");
  if (!userRole(user, row.division)) throw new HttpError(403, "Access denied");
  if (row.finance_only && !canViewFinance(user)) throw new HttpError(403,"Financial access is required");
  const object = await env.FILES.get(row.object_key);
  if (!object) throw new HttpError(404, "File not found");
  const dispositionName = safeFileName(row.file_name).replace(/"/g, "_");
  return new Response(object.body, {
    status: 200,
    headers: {
      ...headers,
      "Content-Type": row.content_type,
      "Content-Length": String(row.byte_size),
      "Content-Disposition": "attachment; filename=\"" + dispositionName.replace(/[^\x20-\x7e]/g, "_") + "\"; filename*=UTF-8''" + encodeURIComponent(dispositionName),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
