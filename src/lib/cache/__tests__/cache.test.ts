import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  __resetLocalCacheForTests,
  buildScopedCacheKey,
  getCachedValue,
  hashCachePayload,
  invalidateConnectionCache,
  setCachedValue,
} from "../cache";

describe("Per-User & Per-Connection Local LRU Cache", () => {
  beforeEach(() => {
    __resetLocalCacheForTests();
  });

  it("isolates cached entries strictly per user and per connection", async () => {
    await setCachedValue("user-a", "conn-1", "widget", "w1", { total: 100 }, 60);
    await setCachedValue("user-b", "conn-1", "widget", "w1", { total: 999 }, 60);
    await setCachedValue("user-a", "conn-2", "widget", "w1", { total: 555 }, 60);

    const a1 = await getCachedValue<{ total: number }>("user-a", "conn-1", "widget", "w1");
    const b1 = await getCachedValue<{ total: number }>("user-b", "conn-1", "widget", "w1");
    const a2 = await getCachedValue<{ total: number }>("user-a", "conn-2", "widget", "w1");

    assert.equal(a1.hit, true);
    assert.equal(b1.hit, true);
    assert.equal(a2.hit, true);
    if (a1.hit && b1.hit && a2.hit) {
      assert.equal(a1.data.total, 100);
      assert.equal(b1.data.total, 999);
      assert.equal(a2.data.total, 555);
    }
  });

  it("invalidates only the target (user, connection) scope in O(1)", async () => {
    await setCachedValue("user-a", "conn-1", "widget", "w1", { ok: 1 }, 60);
    await setCachedValue("user-a", "conn-2", "widget", "w1", { ok: 2 }, 60);
    await setCachedValue("user-b", "conn-1", "widget", "w1", { ok: 3 }, 60);

    await invalidateConnectionCache("user-a", "conn-1");

    const a1 = await getCachedValue("user-a", "conn-1", "widget", "w1");
    const a2 = await getCachedValue("user-a", "conn-2", "widget", "w1");
    const b1 = await getCachedValue("user-b", "conn-1", "widget", "w1");

    assert.equal(a1.hit, false);
    assert.equal(a2.hit, true);
    assert.equal(b1.hit, true);
  });

  it("produces deterministic hashes and safe scoped keys", () => {
    const h1 = hashCachePayload({ sql: "SELECT 1", filters: { a: 2 } });
    const h2 = hashCachePayload({ sql: "SELECT 1", filters: { a: 2 } });
    const h3 = hashCachePayload({ sql: "SELECT 2", filters: { a: 2 } });
    assert.equal(h1, h2);
    assert.notEqual(h1, h3);

    const k = buildScopedCacheKey("u/1", "c:2", 3, "widget", h1);
    assert.match(k, /^dl:v1:u:u_1:c:c_2:ep:3:widget:/);
  });
});
