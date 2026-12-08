export const SIGNATORY_ROLES = ["Faculty Adviser", "Department Dean"];

// Count unique organization people: officers and regular members together,
// with the adviser and dean excluded. A roster can hold a leftover "Member"
// row for someone who is also listed as an officer, so duplicate emails are
// counted once and the officer row is the one kept.
export const countUniqueMembers = (roster = []) => {
  const roleRank = (member) => (member.role === "Member" ? 1 : 0);
  const seen = new Set();
  let count = 0;

  [...roster]
    .filter((member) => !SIGNATORY_ROLES.includes(member.role))
    .sort((left, right) => roleRank(left) - roleRank(right))
    .forEach((member) => {
      const key = String(member.email || member._id || "")
        .trim()
        .toLowerCase();
      if (key) {
        if (seen.has(key)) return;
        seen.add(key);
      }
      count += 1;
    });

  return count;
};

export default countUniqueMembers;
