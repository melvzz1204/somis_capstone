import test from "node:test";
import assert from "node:assert/strict";

import {
  CLEARANCE_ACADEMIC_YEAR,
  CLEARANCE_REQUIREMENTS,
  getClearanceRequirements,
  getClearanceSummary,
} from "../src/util/clearanceStatus.js";

const organization = {
  acronym: "CICSSO",
  name: "College of Information and Computing Sciences Student Organization",
};

const makeFee = (overrides = {}) => ({
  _id: "fee-membership",
  title: "Membership Fee",
  category: "membership_fee",
  academicYear: CLEARANCE_ACADEMIC_YEAR,
  requiresClearance: true,
  applicableToStudent: true,
  ...overrides,
});

test("the hardcoded clearance requirements stay cleared", () => {
  assert.deepEqual(CLEARANCE_REQUIREMENTS, []);
});

test("an unflagged dues collection is not a clearance requirement", () => {
  const requirements = getClearanceRequirements(
    [makeFee({ requiresClearance: false })],
    [],
    CLEARANCE_ACADEMIC_YEAR,
    organization,
    [],
  );

  assert.deepEqual(requirements, []);
});

test("a flagged dues collection with no payment is unpaid", () => {
  const [requirement] = getClearanceRequirements(
    [makeFee()],
    [],
    CLEARANCE_ACADEMIC_YEAR,
    organization,
    [],
  );

  assert.equal(requirement.label, "Membership Fee");
  assert.equal(requirement.status, "Unpaid");
  assert.equal(requirement.isSatisfied, false);
  assert.equal(requirement.sourceFeeId, "fee-membership");
});

test("a verified payment settles the flagged collection", () => {
  const [requirement] = getClearanceRequirements(
    [makeFee()],
    [{ _id: "payment-1", fee: "fee-membership", status: "VERIFIED" }],
    CLEARANCE_ACADEMIC_YEAR,
    organization,
    [],
  );

  assert.equal(requirement.status, "Paid");
  assert.equal(requirement.isSatisfied, true);
  assert.equal(requirement.payment._id, "payment-1");
});

test("a payment allocation settles the flagged collection by fee id", () => {
  const [requirement] = getClearanceRequirements(
    [makeFee()],
    [
      {
        _id: "payment-1",
        status: "VERIFIED",
        feeAllocations: [{ fee: "fee-membership" }],
      },
    ],
    CLEARANCE_ACADEMIC_YEAR,
    organization,
    [],
  );

  assert.equal(requirement.status, "Paid");
  assert.equal(requirement.isSatisfied, true);
});

test("a pending payment marks the collection as for review", () => {
  const [requirement] = getClearanceRequirements(
    [makeFee()],
    [
      {
        _id: "payment-1",
        fee: "fee-membership",
        status: "PENDING_MANUAL_REVIEW",
      },
    ],
    CLEARANCE_ACADEMIC_YEAR,
    organization,
    [],
  );

  assert.equal(requirement.status, "For review");
  assert.equal(requirement.isSatisfied, false);
});

test("a rejected payment marks the collection as rejected", () => {
  const [requirement] = getClearanceRequirements(
    [makeFee()],
    [{ _id: "payment-1", fee: "fee-membership", status: "REJECTED" }],
    CLEARANCE_ACADEMIC_YEAR,
    organization,
    [],
  );

  assert.equal(requirement.status, "Rejected");
  assert.equal(requirement.isSatisfied, false);
});

test("a flagged collection that does not target the student is exempted", () => {
  const [requirement] = getClearanceRequirements(
    [makeFee({ applicableToStudent: false })],
    [],
    CLEARANCE_ACADEMIC_YEAR,
    organization,
    [],
  );

  assert.equal(requirement.status, "Exempted");
  assert.equal(requirement.isSatisfied, true);
});

test("a flagged collection from another academic year is ignored", () => {
  const requirements = getClearanceRequirements(
    [makeFee({ academicYear: "2020 - 2021" })],
    [],
    CLEARANCE_ACADEMIC_YEAR,
    organization,
    [],
  );

  assert.deepEqual(requirements, []);
});

test("two flagged collections in the same category are tracked separately", () => {
  const fees = [
    makeFee({ _id: "fee-a", title: "Membership Fee" }),
    makeFee({ _id: "fee-b", title: "Organization Week" }),
  ];
  const requirements = getClearanceRequirements(
    fees,
    [{ _id: "payment-a", fee: "fee-a", status: "VERIFIED" }],
    CLEARANCE_ACADEMIC_YEAR,
    organization,
    [],
  );

  assert.equal(requirements.length, 2);
  assert.equal(requirements[0].status, "Paid");
  assert.equal(requirements[1].status, "Unpaid");
});

test("the summary clears a student once every flagged collection is paid", () => {
  const summary = getClearanceSummary(
    organization,
    [makeFee()],
    [{ _id: "payment-1", fee: "fee-membership", status: "VERIFIED" }],
    CLEARANCE_ACADEMIC_YEAR,
    [],
  );

  assert.equal(summary.requirements.length, 1);
  assert.equal(summary.satisfiedCount, 1);
  assert.equal(summary.isCleared, true);
});

test("pending flagged collections keep the student uncleared", () => {
  const summary = getClearanceSummary(
    organization,
    [makeFee()],
    [],
    CLEARANCE_ACADEMIC_YEAR,
    [],
  );

  assert.equal(summary.satisfiedCount, 0);
  assert.equal(summary.isCleared, false);
});

test("an empty due status is not treated as cleared", () => {
  const summary = getClearanceSummary(
    organization,
    [],
    [],
    CLEARANCE_ACADEMIC_YEAR,
    [],
  );

  assert.equal(summary.requirements.length, 0);
  assert.equal(summary.satisfiedCount, 0);
  assert.equal(summary.isCleared, false);
});
