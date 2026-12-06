const normalizeFeeRef = (value) => value?._id || value || null;

// Returns the fee allocations of a payment. Legacy single-fee payments fall
// back to their fee field and claimed amount.
export const getPaymentFeeAllocations = (payment = {}) => {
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

export const paymentCoversFee = (payment, feeId) =>
  getPaymentFeeAllocations(payment).some(
    (allocation) => String(allocation.fee) === String(feeId),
  );

export const getPaymentAllocationAmount = (payment, feeId) => {
  const allocation = getPaymentFeeAllocations(payment).find(
    (item) => String(item.fee) === String(feeId),
  );
  return allocation ? allocation.amount : 0;
};
