// Auto-generated resolution numbers use the format ORG-RES-YYYY-NNN, where
// YYYY is the start year of the academic year and NNN is a zero-padded
// sequence per organization. Numbers are assigned when the draft is created so
// the secretary sees the number immediately.

const normalizeOrganizationAcronym = (value) => {
  const cleaned = String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  return cleaned || "ORG";
};

const getResolutionSeriesYear = (academicYear, fallbackDate = new Date()) => {
  const match = String(academicYear || "")
    .trim()
    .match(/^(\d{4})-\d{4}$/);
  return match ? Number(match[1]) : fallbackDate.getFullYear();
};

const formatResolutionNumber = ({ acronym, seriesYear, sequence }) => {
  const year = Number(seriesYear) || new Date().getFullYear();
  const number = Math.max(0, Math.trunc(Number(sequence) || 0));
  return `${normalizeOrganizationAcronym(acronym)}-RES-${year}-${String(
    number,
  ).padStart(3, "0")}`;
};

// Recovers the sequence from both the current format
// (CICSSO-RES-2026-005) and older records (RES-2026-005). A resubmission
// suffix such as -RE2 is ignored so the lineage keeps its base sequence.
const extractResolutionSequence = (value) => {
  const base = String(value || "")
    .trim()
    .replace(/-RE\d+$/i, "");
  const match = base.match(/-(\d+)$/);
  return match ? Number(match[1]) : 0;
};

module.exports = {
  normalizeOrganizationAcronym,
  getResolutionSeriesYear,
  formatResolutionNumber,
  extractResolutionSequence,
};
