import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";

const env = { ALLOWED_ORIGINS: "https://company.github.io,http://localhost:5173" };

test("health is available without a session and is not cached", async () => {
  const response = await worker.fetch(new Request("https://api.example/api/health"), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { ok: true });
});

test("preflight returns only the exact configured origin", async () => {
  const allowed = await worker.fetch(new Request("https://api.example/api/login", {
    method: "OPTIONS", headers: { Origin: "https://company.github.io", "Access-Control-Request-Method": "POST" },
  }), env);
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get("Access-Control-Allow-Origin"), "https://company.github.io");
  assert.match(allowed.headers.get("Access-Control-Allow-Headers"), /Authorization/);

  const denied = await worker.fetch(new Request("https://api.example/api/login", {
    method: "OPTIONS", headers: { Origin: "https://evil.example" },
  }), env);
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("Access-Control-Allow-Origin"), null);
});

test("a disallowed browser origin cannot read an API response", async () => {
  const response = await worker.fetch(new Request("https://api.example/api/health", {
    headers: { Origin: "https://company.github.io.attacker.example" },
  }), env);
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
});

test("unknown API routes return JSON 404", async () => {
  const response = await worker.fetch(new Request("https://api.example/api/missing"), env);
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error, "Not found");
});

test('the same-origin Cloudflare frontend can call the API without allowing unrelated origins',async()=>{
  const response=await worker.fetch(new Request('https://portal.example/api/health',{headers:{Origin:'https://portal.example'}}),{ALLOWED_ORIGINS:''});
  assert.equal(response.status,200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'),'https://portal.example');
  const denied=await worker.fetch(new Request('https://portal.example/api/health',{headers:{Origin:'https://unrelated.example'}}),{ALLOWED_ORIGINS:''});
  assert.equal(denied.status,403);
});

test('static assets never replace API authorization errors or API 404 responses',async()=>{
  let assets=0;
  const bindings={ALLOWED_ORIGINS:'',ASSETS:{async fetch(){assets++;return new Response('Static portal shell');}}};
  assert.equal(await (await worker.fetch(new Request('https://portal.example/'),bindings)).text(),'Static portal shell');
  assert.equal((await worker.fetch(new Request('https://portal.example/api/shipments'),bindings)).status,401);
  const missing=await worker.fetch(new Request('https://portal.example/api/does-not-exist'),bindings);
  assert.equal(missing.status,404);assert.equal((await missing.json()).error,'Not found');
  assert.equal(assets,1);
});
