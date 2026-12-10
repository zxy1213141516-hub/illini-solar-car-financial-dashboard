import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { copySyncKey, isSetupOwner } from "../server/sync-setup.mjs";
const env = {
  EXPENSES_SYNC_SECRET: randomBytes(32).toString("base64url"),
  EXPENSES_SETUP_EMAILS: "owner@example.test",
  EXPENSES_READER_EMAILS: "reader@example.test",
};
const owner = { userId: "site-owner", email: "owner@example.test" };
const request = (changes = {}) => new Request("https://site.example/api/sync/setup-key", {
  method: "POST",
  headers: { "origin": "https://site.example", "content-type": "application/json", "sec-fetch-site": "same-origin", ...changes },
  body: "{}",
});
test("secret access is separate owner permission, never inherited by readers", async () => {
  assert.equal(isSetupOwner(owner, env), true);
  assert.equal(isSetupOwner({ userId: "reader", email: "reader@example.test" }, env), false);
  assert.equal(copySyncKey(request(), env, null).status, 401);
  assert.equal(copySyncKey(request(), env, { userId: "reader", email: "reader@example.test" }).status, 403);
  assert.equal(copySyncKey(request(), { ...env, EXPENSES_SETUP_EMAILS: "" }, owner).status, 403);
});
test("secret response is owner-only and never cacheable", async () => {
  const r = copySyncKey(request(), env, owner);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("cache-control"), /no-store/);
  assert.equal(r.headers.get("access-control-allow-origin"), null);
  assert.equal((await r.json()).secret, env.EXPENSES_SYNC_SECRET);
});
test("cross-origin/missing origin, unsafe method and unset secret fail closed", () => {
  assert.equal(copySyncKey(request({ origin: "https://attacker.example" }), env, owner).status, 403);
  assert.equal(copySyncKey(request({ "sec-fetch-site": "cross-site" }), env, owner).status, 403);
  assert.equal(copySyncKey(request({ "content-type": "text/plain" }), env, owner).status, 403);
  const noOrigin = request(); noOrigin.headers.delete("origin");
  assert.equal(copySyncKey(noOrigin, env, owner).status, 403);
  assert.equal(copySyncKey(new Request("https://site.example/api/sync/setup-key"), env, owner).status, 405);
  assert.equal(copySyncKey(request(), { ...env, EXPENSES_SYNC_SECRET: "" }, owner).status, 503);
});
