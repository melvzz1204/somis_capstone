const test = require("node:test");
const assert = require("node:assert/strict");

const {
  buildTargetMemberSnapshot,
  feeMatchesMemberYear,
  mergeMemberIntoFeeTargets,
  addMemberToActiveFees,
  removeMemberFromFeeTargets,
} = require("../src/util/feeTargetSync");

const baseMember = (overrides = {}) => ({
  _id: "member-1",
  name: "New Member",
  email: "  New.Member@Example.com ",
  idNumber: "26B0001",
  year: "1st Year",
  program: "BS Information Technology",
  section: "BSIT - 1A",
  role: "Member",
  organization: "org-1",
  ...overrides,
});

const baseFee = (overrides = {}) => ({
  _id: "fee-1",
  org: "org-1",
  title: "Intrams Fee",
  amount: 480,
  targetYearLevel: "All",
  status: "active",
  approvalStatus: "approved",
  targetMembers: [],
  targetMemberCount: 0,
  expectedCollection: 0,
  saved: 0,
  async save() {
    this.saved += 1;
  },
  ...overrides,
});

const fakeFeeModel = (fees) => ({
  find: async (query) => {
    const orgIds = query?.org?.$in || [];
    const excludedStatuses = query?.status?.$nin || [];
    const allowedApprovals = query?.approvalStatus?.$in;
    return fees.filter((fee) => {
      if (orgIds.length && !orgIds.includes(fee.org)) return false;
      if (excludedStatuses.includes(fee.status)) return false;
      if (allowedApprovals && !allowedApprovals.includes(fee.approvalStatus)) {
        return false;
      }
      return true;
    });
  },
});

const fakeUserModel = (user) => ({
  findOne: () => ({
    select() {
      return this;
    },
    async lean() {
      return user;
    },
  }),
});

const resolveOwnAndParent = async (organization) => [organization, "parent-1"];

test("buildTargetMemberSnapshot normalizes roster fields", () => {
  const snapshot = buildTargetMemberSnapshot(baseMember(), "student-1");
  assert.equal(snapshot.member, "member-1");
  assert.equal(snapshot.student, "student-1");
  assert.equal(snapshot.email, "new.member@example.com");
  assert.equal(snapshot.studentIdNumber, "26B0001");
  assert.equal(snapshot.yearLevel, "1st Year");
  assert.equal(snapshot.role, "Member");
});

test("feeMatchesMemberYear accepts All and matching year levels", () => {
  assert.equal(
    feeMatchesMemberYear({ targetYearLevel: "All" }, baseMember()),
    true,
  );
  assert.equal(
    feeMatchesMemberYear({ targetYearLevel: "1st Year" }, baseMember()),
    true,
  );
  assert.equal(
    feeMatchesMemberYear({ targetYearLevel: "2nd Year" }, baseMember()),
    false,
  );
});

test("mergeMemberIntoFeeTargets adds a member and refreshes totals", () => {
  const fee = baseFee();
  const changed = mergeMemberIntoFeeTargets(fee, baseMember(), "student-1");

  assert.equal(changed, true);
  assert.equal(fee.targetMembers.length, 1);
  assert.equal(fee.targetMemberCount, 1);
  assert.equal(fee.expectedCollection, 480);
  assert.equal(fee.targetMembers[0].student, "student-1");
});

test("mergeMemberIntoFeeTargets dedupes by email", () => {
  const fee = baseFee({
    targetMembers: [
      {
        member: "existing",
        name: "New Member",
        email: "new.member@example.com",
      },
    ],
    targetMemberCount: 1,
    expectedCollection: 480,
  });

  const changed = mergeMemberIntoFeeTargets(fee, baseMember());
  assert.equal(changed, false);
  assert.equal(fee.targetMembers.length, 1);
  assert.equal(fee.targetMemberCount, 1);
});

test("addMemberToActiveFees adds to own and parent active fees", async () => {
  const ownFee = baseFee({ _id: "own-fee", org: "org-1" });
  const parentFee = baseFee({ _id: "parent-fee", org: "parent-1" });
  const archivedFee = baseFee({
    _id: "archived-fee",
    org: "org-1",
    status: "archived",
  });
  const rejectedFee = baseFee({
    _id: "rejected-fee",
    org: "org-1",
    approvalStatus: "rejected",
  });

  const result = await addMemberToActiveFees(baseMember(), {
    Fee: fakeFeeModel([ownFee, parentFee, archivedFee, rejectedFee]),
    User: fakeUserModel({ _id: "student-1" }),
    getMemberOrganizationIds: resolveOwnAndParent,
  });

  assert.equal(result.updated, 2);
  assert.equal(ownFee.targetMemberCount, 1);
  assert.equal(parentFee.targetMemberCount, 1);
  assert.equal(ownFee.expectedCollection, 480);
  assert.equal(parentFee.expectedCollection, 480);
  assert.equal(ownFee.targetMembers[0].student, "student-1");
  assert.equal(archivedFee.targetMemberCount, 0);
  assert.equal(rejectedFee.targetMemberCount, 0);
  assert.equal(ownFee.saved, 1);
  assert.equal(parentFee.saved, 1);
});

test("addMemberToActiveFees skips year levels that do not match", async () => {
  const firstYearFee = baseFee({
    _id: "first-year",
    targetYearLevel: "1st Year",
  });
  const secondYearFee = baseFee({
    _id: "second-year",
    targetYearLevel: "2nd Year",
  });

  const result = await addMemberToActiveFees(baseMember(), {
    Fee: fakeFeeModel([firstYearFee, secondYearFee]),
    User: fakeUserModel(null),
    getMemberOrganizationIds: resolveOwnAndParent,
  });

  assert.equal(result.updated, 1);
  assert.equal(firstYearFee.targetMemberCount, 1);
  assert.equal(secondYearFee.targetMemberCount, 0);
});

test("addMemberToActiveFees ignores advisers and deans", async () => {
  const fee = baseFee();
  const result = await addMemberToActiveFees(
    baseMember({ role: "Faculty Adviser" }),
    {
      Fee: fakeFeeModel([fee]),
      User: fakeUserModel(null),
      getMemberOrganizationIds: resolveOwnAndParent,
    },
  );

  assert.equal(result.updated, 0);
  assert.equal(fee.targetMemberCount, 0);
  assert.equal(fee.saved, 0);
});

test("addMemberToActiveFees does not duplicate an existing target", async () => {
  const fee = baseFee({
    targetMembers: [
      { member: "member-1", name: "New Member", email: "new.member@example.com" },
    ],
    targetMemberCount: 1,
    expectedCollection: 480,
  });

  const result = await addMemberToActiveFees(baseMember(), {
    Fee: fakeFeeModel([fee]),
    User: fakeUserModel(null),
    getMemberOrganizationIds: resolveOwnAndParent,
  });

  assert.equal(result.updated, 0);
  assert.equal(fee.targetMemberCount, 1);
  assert.equal(fee.saved, 0);
});

test("removeMemberFromFeeTargets removes the email and refreshes totals", async () => {
  const fee = baseFee({
    targetMembers: [
      { member: "member-1", name: "New Member", email: "new.member@example.com" },
      { member: "member-2", name: "Other Member", email: "other@example.com" },
    ],
    targetMemberCount: 2,
    expectedCollection: 960,
  });

  const result = await removeMemberFromFeeTargets(baseMember(), {
    Fee: fakeFeeModel([fee]),
    getMemberOrganizationIds: resolveOwnAndParent,
  });

  assert.equal(result.updated, 1);
  assert.deepEqual(result.feeIds, ["fee-1"]);
  assert.equal(fee.targetMembers.length, 1);
  assert.equal(fee.targetMembers[0].email, "other@example.com");
  assert.equal(fee.targetMemberCount, 1);
  assert.equal(fee.expectedCollection, 480);
  assert.equal(fee.saved, 1);
});

test("removeMemberFromFeeTargets leaves unrelated and closed fees alone", async () => {
  const unrelated = baseFee({
    _id: "fee-2",
    targetMembers: [{ name: "Other", email: "other@example.com" }],
    targetMemberCount: 1,
    expectedCollection: 480,
  });
  const closed = baseFee({
    _id: "fee-3",
    status: "closed",
    targetMembers: [{ name: "New Member", email: "new.member@example.com" }],
    targetMemberCount: 1,
    expectedCollection: 480,
  });

  const result = await removeMemberFromFeeTargets(baseMember(), {
    Fee: fakeFeeModel([unrelated, closed]),
    getMemberOrganizationIds: resolveOwnAndParent,
  });

  assert.equal(result.updated, 0);
  assert.equal(unrelated.targetMemberCount, 1);
  assert.equal(closed.targetMemberCount, 1);
  assert.equal(unrelated.saved, 0);
  assert.equal(closed.saved, 0);
});

