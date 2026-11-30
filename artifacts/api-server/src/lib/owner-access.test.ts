import assert from "node:assert/strict";
import test from "node:test";
import { isOwnerAccount } from "./owner-access.js";

test("only the exact configured owner is authorized", () => {
  assert.equal(isOwnerAccount("user_owner", "user_owner"), true);
  assert.equal(isOwnerAccount("user_owner", " user_owner "), true);
  assert.equal(isOwnerAccount("user_member", "user_owner"), false);
  assert.equal(isOwnerAccount("user_Owner", "user_owner"), false);
});

test("missing authentication and missing or malformed owner configuration deny access", () => {
  assert.equal(isOwnerAccount(null, "user_owner"), false);
  assert.equal(isOwnerAccount(undefined, "user_owner"), false);
  assert.equal(isOwnerAccount("user_owner", ""), false);
  assert.equal(isOwnerAccount("owner@example.invalid", "owner@example.invalid"), false);
  assert.equal(isOwnerAccount("admin", "admin"), false);
});
