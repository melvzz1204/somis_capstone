const YEAR_LEVEL_NUMBER = {
  "1st Year": "1",
  "2nd Year": "2",
  "3rd Year": "3",
  "4th Year": "4",
  "5th Year": "5",
};

const getProgramAcronym = (programName = "") => {
  const words = String(programName).trim().split(/\s+/).filter(Boolean);

  if (words.length === 0) return "";
  if (words.length === 1) return words[0].toUpperCase();

  return words
    .map((word, index) =>
      index === 0 ? word.replace(/[^a-zA-Z0-9]/g, "") : word.charAt(0),
    )
    .join("")
    .toUpperCase();
};

const getYearNumber = (value = "") =>
  YEAR_LEVEL_NUMBER[value] || String(value).match(/\d+/)?.[0] || "";

// Canonical section format used across SOMIS: BSIT-1A.
const normalizeSection = (section = "", programName = "", yearLevel = "") => {
  const raw = String(section ?? "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .replace(/^SECTION\s+/, "")
    .trim();
  if (!raw) return "";

  const acronym =
    getProgramAcronym(programName) || (raw.match(/^[A-Z]{2,}/)?.[0] || "");
  // Keep the year already written in the section. The year level is only a
  // fallback for entries such as "A" that do not carry a year.
  const year = raw.match(/([1-5])/)?.[1] || getYearNumber(yearLevel);

  const trailingLetter = raw.match(/([A-Z])\s*$/)?.[1] || "";
  const hasSectionLetter =
    Boolean(trailingLetter) &&
    !(acronym && raw.replace(/\s+/g, "") === acronym);

  const prefix = acronym && year ? `${acronym}-${year}` : "";
  if (prefix) {
    return hasSectionLetter ? `${prefix}${trailingLetter}` : prefix;
  }
  if (hasSectionLetter) return trailingLetter;

  return raw.replace(/\s*-\s*/g, "-").replace(/\s+/g, "");
};

module.exports = {
  getProgramAcronym,
  normalizeSection,
  getSectionPrefix: (programName = "", yearLevel = "") => {
    const acronym = getProgramAcronym(programName);
    const yearNumber = getYearNumber(yearLevel);
    return acronym && yearNumber ? `${acronym}-${yearNumber}` : "";
  },
};
