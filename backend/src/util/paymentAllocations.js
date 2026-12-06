const normalizeFeeRef = (value) => value?._id || value || null;

// Returns the per-fee allocations of a payment. Legacy payments without an
// explicit allocation list fall back to their single fee and claimed amount.
const getPaymentFeeAllocations = (payment = {}) => {
  if (!payment) return [];
  const allocations = Array.isArray(payment.feeAllocations)
    ? payment.feeAllocations
    : [];

  const normalized = allocations
    .map((allocation) => ({
      fee: normalizeFeeRef(allocation?.fee),
      amount: Number(allocation?.amount || 0),
    }))
    .filter((allocation) => Boolean(allocation.fee));

  if (normalized.length) return normalized;

  const fee = normalizeFeeRef(payment.fee);
  if (fee) {
    return [{ fee, amount: Number(payment.claimedAmount || 0) }];
  }

  return [];
};

const paymentCoversFee = (payment, feeId) =>
  getPaymentFeeAllocations(payment).some(
    (allocation) => String(allocation.fee) === String(feeId),
  );

module.exports = {
  getPaymentFeeAllocations,
  paymentCoversFee,
};
