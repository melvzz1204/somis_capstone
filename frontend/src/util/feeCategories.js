// Shared fee category options derived from the Organization Plan projects.
// The resolution's dues plan and the dues creation form must always use the
// same project based categories instead of a fixed clearance list.
const firstTitleLine = (value) =>
  String(value || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) || "";

// The category label of one plan project. The Program / Service wins; a
// project without one falls back to the first title line.
export const getProjectFeeCategory = (project) =>
  String(project?.programService || "").trim() ||
  firstTitleLine(project?.title);

export const buildFeeCategories = ({ projects = [] } = {}) => {
  const seen = new Set();
  const categories = [];

  for (const project of Array.isArray(projects) ? projects : []) {
    const label = getProjectFeeCategory(project);
    if (!label) continue;

    const key = label.toLowerCase();
    if (seen.has(key)) continue;

    seen.add(key);
    categories.push({ value: label, label });
  }

  return categories;
};

export default buildFeeCategories;
