const DIVISIONS = new Set(["solar", "batteries", "equipment"]);
const ROLES = new Set(["admin", "supply_manager", "sales"]);
const SHIPMENT_STATUSES = new Set(["booked", "in_transit", "customs", "arrived", "delivered", "exception"]);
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
    const origin = request.headers.get("Origin");
    const allowedOrigins = parseOrigins(env.ALLOWED_ORIGINS);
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
      if (path === "/api/users" && request.method === "GET") return await listUsers(request, env, corsHeaders);
      if (path === "/api/users" && request.method === "POST") return await createUser(request, env, corsHeaders);
      const userMatch = path.match(/^\/api\/users\/([^/]+)$/);
      if (userMatch && request.method === "PATCH") return await updateUser(request, env, decodeURIComponent(userMatch[1]), corsHeaders);
      return json({ error: "Not found" }, 404, corsHeaders);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status, corsHeaders);
      // Never log credentials or request bodies. Runtime logs retain only a route-level marker.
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
  if (user.role === "admin" || user.role === "supply_manager") return true;
  return user.role === "sales" && user.division === division;
}

function publicUser(user) {
  return { id: user.id, username: user.username, name: user.name, role: user.role, division: user.division };
}

function userFromRow(row) {
  return row ? {
    id: row.id, username: row.username, name: row.name, role: row.role, division: row.division,
    password_salt: row.password_salt, password_hash: row.password_hash,
    password_iterations: row.password_iterations, disabled: row.disabled,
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
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: fromHex(saltHex), iterations }, key, 256);
  return toHex(bits);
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
  if (password.length < 12) throw new HttpError(400, "Password must be at least 12 characters");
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

async function shipmentDetails(env, rows) {
  const shipments = [];
  for (const row of rows) {
    const [eventRows, fileRows] = await Promise.all([
      env.DB.prepare("SELECT e.id, e.kind, e.summary, e.changes_json, e.created_at, u.id AS actor_id, u.name AS actor_name FROM shipment_events e JOIN users u ON u.id = e.actor_id WHERE e.shipment_id = ? ORDER BY e.created_at DESC").bind(row.id).all(),
      env.DB.prepare("SELECT id, file_name, content_type, byte_size, uploaded_by, created_at FROM attachments WHERE shipment_id = ? ORDER BY created_at DESC").bind(row.id).all(),
    ]);
    shipments.push({
      id: row.id, reference: row.reference, division: row.division, customer: row.customer,
      origin: row.origin, destination: row.destination, carrier: row.carrier,
      containerNo: row.container_no, billOfLading: row.bill_of_lading, eta: row.eta,
      status: row.status, location: row.location, notes: row.notes, contents: parseJson(row.contents_json, []),
      createdAt: row.created_at, updatedAt: row.updated_at,
      events: (eventRows.results || []).map((event) => ({
        id: event.id, kind: event.kind, summary: event.summary, changes: parseJson(event.changes_json, {}),
        createdAt: event.created_at, actor: { id: event.actor_id, name: event.actor_name },
      })),
      files: (fileRows.results || []).map((file) => ({
        id: file.id, name: file.file_name, contentType: file.content_type, size: file.byte_size,
        uploadedBy: file.uploaded_by, createdAt: file.created_at,
      })),
    });
  }
  return shipments;
}

function parseJson(value, fallback) { try { return JSON.parse(value); } catch { return fallback; } }

async function listShipments(request, env, headers) {
  const { user } = await requireUser(request, env);
  const result = user.role === "sales"
    ? await env.DB.prepare("SELECT * FROM shipments WHERE division = ? ORDER BY updated_at DESC").bind(user.division).all()
    : await env.DB.prepare("SELECT * FROM shipments ORDER BY updated_at DESC").all();
  return json({ shipments: await shipmentDetails(env, result.results || []) }, 200, headers);
}

function shipmentInput(input, partial = false) {
  const map = {
    reference: ["reference", 100], customer: ["customer", 200], origin: ["origin", 200], destination: ["destination", 200],
    carrier: ["carrier", 200], containerNo: ["container_no", 120], billOfLading: ["bill_of_lading", 120],
    notes: ["notes", 4000], location: ["location", 200],
  };
  const result = {};
  for (const [clientKey, [column, limit]] of Object.entries(map)) {
    if (!partial || Object.hasOwn(input, clientKey)) result[column] = safeString(input[clientKey] ?? "", limit, clientKey === "reference");
  }
  if (!partial || Object.hasOwn(input, "division")) result.division = divisionValue(input.division);
  if (!partial || Object.hasOwn(input, "eta")) {
    const eta = nullableString(input.eta, 40);
    if (eta && Number.isNaN(Date.parse(eta))) throw new HttpError(400, "Invalid ETA");
    result.eta = eta;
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
  const shipment = shipmentInput(input);
  const shipmentId = id();
  const timestamp = now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO shipments (id, division, reference, customer, origin, destination, carrier, container_no, bill_of_lading, eta, status, notes, contents_json, created_by, created_at, updated_at, location) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(shipmentId, shipment.division, shipment.reference, shipment.customer, shipment.origin, shipment.destination, shipment.carrier, shipment.container_no, shipment.bill_of_lading, shipment.eta, shipment.status, shipment.notes, shipment.contents_json, user.id, timestamp, timestamp, shipment.location),
    env.DB.prepare("INSERT INTO shipment_events (id, shipment_id, actor_id, kind, summary, changes_json, created_at) VALUES (?, ?, ?, 'created', ?, ?, ?)")
      .bind(id(), shipmentId, user.id, "Shipment created", JSON.stringify({ reference: shipment.reference, status: shipment.status }), timestamp),
  ]);
  const row = await env.DB.prepare("SELECT * FROM shipments WHERE id = ?").bind(shipmentId).first();
  return json({ shipment: (await shipmentDetails(env, [row]))[0] }, 201, headers);
}

async function updateShipment(request, env, shipmentId, headers) {
  const { user } = await requireUser(request, env);
  requireRole(user, ["admin", "supply_manager"]);
  const row = await env.DB.prepare("SELECT * FROM shipments WHERE id = ?").bind(shipmentId).first();
  if (!row) throw new HttpError(404, "Shipment not found");
  const body = await readJson(request);
  const changes = body?.changes;
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) throw new HttpError(400, "Changes are required");
  const permitted = new Set(["reference", "division", "customer", "origin", "destination", "carrier", "containerNo", "billOfLading", "eta", "status", "location", "notes", "contents"]);
  if (Object.keys(changes).some((key) => !permitted.has(key))) throw new HttpError(400, "Unsupported shipment field");
  const normalized = shipmentInput(changes, true);
  if (!Object.keys(normalized).length) throw new HttpError(400, "No shipment changes supplied");
  const before = {};
  const after = {};
  for (const [column, value] of Object.entries(normalized)) {
    const publicKey = column === "container_no" ? "containerNo" : column === "bill_of_lading" ? "billOfLading" : column === "contents_json" ? "contents" : column;
    before[publicKey] = column === "contents_json" ? parseJson(row[column], []) : row[column];
    after[publicKey] = column === "contents_json" ? parseJson(value, []) : value;
  }
  const sets = Object.keys(normalized).map((column) => column + " = ?");
  const timestamp = now();
  sets.push("updated_at = ?");
  const values = [...Object.values(normalized), timestamp, shipmentId];
  const note = body.note === undefined ? "Shipment updated" : safeString(body.note, 500, true);
  await env.DB.batch([
    env.DB.prepare("UPDATE shipments SET " + sets.join(", ") + " WHERE id = ?").bind(...values),
    env.DB.prepare("INSERT INTO shipment_events (id, shipment_id, actor_id, kind, summary, changes_json, created_at) VALUES (?, ?, ?, 'updated', ?, ?, ?)")
      .bind(id(), shipmentId, user.id, note, JSON.stringify({ before, after }), timestamp),
  ]);
  const updated = await env.DB.prepare("SELECT * FROM shipments WHERE id = ?").bind(shipmentId).first();
  return json({ shipment: (await shipmentDetails(env, [updated]))[0] }, 200, headers);
}

async function listOrders(request, env, headers) {
  const { user } = await requireUser(request, env);
  const result = user.role === "sales"
    ? await env.DB.prepare("SELECT o.*, u.name AS submitter_name FROM orders o JOIN users u ON u.id=o.submitted_by WHERE o.division = ? ORDER BY o.created_at DESC").bind(user.division).all()
    : await env.DB.prepare("SELECT o.*, u.name AS submitter_name FROM orders o JOIN users u ON u.id=o.submitted_by ORDER BY o.created_at DESC").all();
  const orders = (result.results || []).map((row) => ({
    ...parseJson(row.payload_json, {}), id: row.id, reference: row.reference, division: row.division,
    status: row.status, submittedBy: { id: row.submitted_by, name: row.submitter_name },
    createdAt: row.created_at, updatedAt: row.updated_at,
  }));
  return json({ orders }, 200, headers);
}

async function createOrder(request, env, headers) {
  const { user } = await requireUser(request, env);
  const body = await readJson(request);
  const order = body?.order;
  if (!order || typeof order !== "object" || Array.isArray(order)) throw new HttpError(400, "Order is required");
  const division = divisionValue(order.division || user.division);
  if (user.role === "sales" && division !== user.division) throw new HttpError(403, "Access denied");
  const payload = structuredClone(order);
  delete payload.password;
  for (const key of ["id", "status", "submittedBy", "createdAt", "updatedAt"]) delete payload[key];
  if (JSON.stringify(payload).length > 40000) throw new HttpError(413, "Order is too large");
  const orderId = id();
  const timestamp = now();
  const reference = safeString(order.reference || ("ORD-" + orderId.slice(0, 8).toUpperCase()), 100, true);
  const status = "submitted";
  await env.DB.prepare("INSERT INTO orders (id, division, reference, status, submitted_by, payload_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(orderId, division, reference, status, user.id, JSON.stringify(payload), timestamp, timestamp).run();
  return json({ order: { ...payload, id: orderId, reference, division, status, submittedBy: { id: user.id, name: user.name }, createdAt: timestamp, updatedAt: timestamp } }, 201, headers);
}

async function listUsers(request, env, headers) {
  const { user } = await requireUser(request, env);
  requireRole(user, ["admin"]);
  const result = await env.DB.prepare("SELECT id, username, name, role, division, disabled, created_at, updated_at FROM users ORDER BY name COLLATE NOCASE").all();
  return json({ users: (result.results || []).map((row) => ({ ...publicUser(row), disabled: Boolean(row.disabled), createdAt: row.created_at, updatedAt: row.updated_at })) }, 200, headers);
}

function validateUserData(input, partial = false, existingRole = null) {
  const data = {};
  if (!partial || Object.hasOwn(input, "username")) data.username = safeString(input.username, 80, true);
  if (!partial || Object.hasOwn(input, "name")) data.name = safeString(input.name, 120, true);
  if (!partial || Object.hasOwn(input, "role")) {
    if (!ROLES.has(input.role)) throw new HttpError(400, "Invalid role");
    data.role = input.role;
  }
  const targetRole = input.role || existingRole;
  if (!partial || Object.hasOwn(input, "division")) data.division = targetRole === "sales" ? divisionValue(input.division) : null;
  if (partial && Object.hasOwn(input, "disabled")) {
    if (typeof input.disabled !== "boolean") throw new HttpError(400, "Invalid disabled value");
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
  if (password.length < 12) throw new HttpError(400, "Password must be at least 12 characters");
  const credential = await hashPassword(password);
  const timestamp = now();
  const userId = id();
  await env.DB.prepare("INSERT INTO users (id, username, name, role, division, password_salt, password_hash, password_iterations, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(userId, data.username, data.name, data.role, data.division, credential.salt, credential.hash, credential.iterations, timestamp, timestamp).run();
  return json({ user: { id: userId, ...data, disabled: false, createdAt: timestamp, updatedAt: timestamp } }, 201, headers);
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
  const allowed = new Set(["username", "name", "role", "division", "disabled", "password"]);
  if (Object.keys(changes).some((key) => !allowed.has(key))) throw new HttpError(400, "Unsupported user field");
  const data = validateUserData(changes, true, current.role);
  const nextRole = data.role || current.role;
  const nextDivision = Object.hasOwn(data, "division") ? data.division : current.division;
  if (nextRole === "sales" && !nextDivision) throw new HttpError(400, "Sales users need a division");
  if (nextRole !== "sales" && nextDivision !== null) data.division = null;
  const password = changes.password === undefined ? null : passwordValue(changes.password);
  if (password !== null && password.length < 12) throw new HttpError(400, "Password must be at least 12 characters");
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
  const updated = await env.DB.prepare("SELECT id, username, name, role, division, disabled, created_at, updated_at FROM users WHERE id = ?").bind(userId).first();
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
      env.DB.prepare("INSERT INTO attachments (id, shipment_id, object_key, file_name, content_type, byte_size, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(fileId, shipmentId, objectKey, fileName, contentType, file.size, user.id, timestamp),
      env.DB.prepare("INSERT INTO shipment_events (id, shipment_id, actor_id, kind, summary, changes_json, created_at) VALUES (?, ?, ?, 'file_added', ?, ?, ?)")
        .bind(id(), shipmentId, user.id, "Shipment file added", JSON.stringify({ fileName, size: file.size, contentType }), timestamp),
    ]);
  } catch (error) {
    await env.FILES.delete(objectKey);
    throw error;
  }
  const metadata = { id: fileId, name: fileName, contentType, size: file.size, uploadedBy: user.id, createdAt: timestamp };
  return json({ file: metadata }, 201, headers);
}

async function downloadFile(request, env, fileId, headers) {
  const { user } = await requireUser(request, env);
  const row = await env.DB.prepare("SELECT a.*, s.division FROM attachments a JOIN shipments s ON s.id = a.shipment_id WHERE a.id = ?").bind(fileId).first();
  if (!row) throw new HttpError(404, "File not found");
  if (!userRole(user, row.division)) throw new HttpError(403, "Access denied");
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
