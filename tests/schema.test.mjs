import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

test("D1 schema creates the expected tables and enforces account/role scope constraints", () => {
  const schema = readFileSync(new URL("../worker/schema.sql", import.meta.url), "utf8");
  const migration = readFileSync(new URL("../worker/migrations/0001_init.sql", import.meta.url), "utf8");
  assert.equal(migration, schema);
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(schema);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((row) => row.name);
    assert.deepEqual(tables, ["attachments", "login_attempts", "orders", "sessions", "shipment_events", "shipments", "users"]);
    assert.throws(() => db.prepare("INSERT INTO users (id, username, name, role, division, password_salt, password_hash, password_iterations, created_at, updated_at) VALUES ('u', 'u', 'User', 'sales', NULL, 's', 'h', 1, 't', 't')").run(), /CHECK constraint failed/);
    assert.throws(() => db.prepare("INSERT INTO shipments (id, division, reference, status, created_by, created_at, updated_at) VALUES ('s', 'solar', 'REF-1', 'bogus', 'missing', 't', 't')").run(), /CHECK constraint failed/);
  } finally {
    db.close();
  }
});
