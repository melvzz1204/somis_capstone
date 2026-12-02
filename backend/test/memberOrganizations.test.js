const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const {
  getMemberOrganizationIds,
} = require("../src/util/memberOrganizations");

test("a regular member is scoped to their own organization", async () => {
  const orgId = new mongoose.Types.ObjectId();
  const ids = await getMemberOrganizationIds(orgId, async () => ({
    _id: orgId,
    organizationType: "parent",
    parentOrganization: null,
  }));

  assert.deepEqual(ids.map(String), [String(orgId)]);
});

test("a class member also sees the parent organization dues", async () => {
  const classId = new mongoose.Types.ObjectId();
  const parentId = new mongoose.Types.ObjectId();
  const ids = await getMemberOrganizationIds(classId, async () => ({
    _id: classId,
    organizationType: "class",
    parentOrganization: parentId,
  }));

  assert.deepEqual(ids.map(String), [String(classId), String(parentId)]);
});

test("a missing organization does not expose any dues scope", async () => {
  assert.deepEqual(await getMemberOrganizationIds(null, async () => null), []);
});

test("an unknown organization falls back to the account's organization id", async () => {
  const orgId = new mongoose.Types.ObjectId();
  const ids = await getMemberOrganizationIds(orgId, async () => null);

  assert.deepEqual(ids.map(String), [String(orgId)]);
});
