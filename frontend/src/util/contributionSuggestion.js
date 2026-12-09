const roundMoney = (value) =>
  Math.round((Number(value) || 0) * 100) / 100;

// Suggest a per-student contribution that covers the remaining project budget
// after the other funding sources. The result is rounded up so the projected
// collection does not fall short of the target.
export function computeSuggestedContribution({
  budget = 0,
  otherFunding = 0,
  targetCount = 0,
} = {}) {
  const projectBudget = Math.max(0, roundMoney(budget));
  const other = Math.max(0, roundMoney(otherFunding));
  const required = Math.max(0, roundMoney(projectBudget - other));
  const students = Math.max(0, Math.floor(Number(targetCount) || 0));

  if (students <= 0 || required <= 0) {
    return {
      budget: projectBudget,
      otherFunding: other,
      required,
      targetCount: students,
      rate: 0,
      projected: 0,
      surplus: 0,
    };
  }

  const rate = Math.ceil((required / students) * 100) / 100;
  const projected = roundMoney(rate * students);

  return {
    budget: projectBudget,
    otherFunding: other,
    required,
    targetCount: students,
    rate,
    projected,
    surplus: roundMoney(Math.max(0, projected - required)),
  };
}

export default computeSuggestedContribution;
