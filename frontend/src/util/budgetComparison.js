// Compares a resolution's expected funding with the expected budget of its
// linked plan project. The result is informational only: the form shows a
// warning when the funding is below the budget but does not block submission.

const roundMoney = (value) => Math.round((Number(value) || 0) * 100) / 100;

export const compareFundingToBudget = ({
  expectedBudget = 0,
  duesExpected = 0,
  totalFunding = 0,
} = {}) => {
  const budget = Math.max(0, roundMoney(expectedBudget));
  const dues = Math.max(0, roundMoney(duesExpected));
  const total = Math.max(0, roundMoney(totalFunding));

  if (budget <= 0) {
    return { status: "none", gap: 0, duesGap: 0 };
  }

  const gap = roundMoney(Math.max(0, budget - total));
  const duesGap = roundMoney(Math.max(0, budget - dues));

  if (gap > 0) {
    return { status: "below", gap, duesGap };
  }

  return {
    status: duesGap > 0 ? "covered" : "met",
    gap: 0,
    duesGap,
  };
};

export default compareFundingToBudget;
