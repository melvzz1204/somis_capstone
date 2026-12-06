const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const {
  getPaymentFeeAllocations,
  paymentCoversFee,
} = require("../src/util/paymentAllocations");

test("a bulk payment returns one allocation per fee", () => {
  const firstFee = new mongoose.Types.ObjectId();
  const secondFee = new mongoose.Types.ObjectId();
  const allocations = getPaymentFeeAllocations({
    claimedAmount: 250,
    feeAllocations: [
      { fee: firstFee, amount: 100 },
      { fee: secondFee, amount: 150 },
    ],
  });

  assert.equal(allocations.length, 2);
  assert.equal(String(allocations[0].fee), String(firstFee));
  assert.equal(allocations[0].amount, 100);
  assert.equal(String(allocations[1].fee), String(secondFee));
  assert.equal(allocations[1].amount, 150);
});

test("a legacy single-fee payment falls back to its fee and claimed amount", () => {
  const fee = new mongoose.Types.ObjectId();
  const allocations = getPaymentFeeAllocations({
    fee,
    claimedAmount: 175,
  });

  assert.equal(allocations.length, 1);
  assert.equal(String(allocations[0].fee), String(fee));
  assert.equal(allocations[0].amount, 175);
});

test("paymentCoversFee detects both bulk and legacy payments", () => {
  const fee = new mongoose.Types.ObjectId();
  assert.equal(
    paymentCoversFee(
      { feeAllocations: [{ fee, amount: 100 }] },
      fee,
    ),
    true,
  );
  assert.equal(paymentCoversFee({ fee, claimedAmount: 100 }, fee), true);
  assert.equal(
    paymentCoversFee({ fee: new mongoose.Types.ObjectId() }, fee),
    false,
  );
});

test("a payment without fees has no allocations", () => {
  assert.deepEqual(getPaymentFeeAllocations({ claimedAmount: 100 }), []);
  assert.deepEqual(getPaymentFeeAllocations(null), []);
});
