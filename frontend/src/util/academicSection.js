const YEAR_LEVEL_NUMBER = {
  "1st Year": "1",
  "2nd Year": "2",
  "3rd Year": "3",
  "4th Year": "4",
  "5th Year": "5",
};

// Canonical year levels used by student profiles and roster records.
export const YEAR_LEVEL_OPTIONS = [
  "1st Year",
  "2nd Year",
  "3rd Year",
  "4th Year",
  "5th Year+",
];

export function getProgramAcronym(programName = "") {
  const words = String(programName).trim().split(/\s+/).filter(Boolean);

  if (words.length === 0) return "";
  if (words.length === 1) return words[0].toUpperCase();

  return words
    .map((word, index) =>
      index === 0 ? word.replace(/[^a-zA-Z0-9]/g, "") : word.charAt(0),
    )
    .join("")
    .toUpperCase();
}

const getYearNumber = (value = "") =>
  YEAR_LEVEL_NUMBER[value] || String(value).match(/\d+/)?.[0] || "";

// Canonical section format used across SOMIS: BSIT-1A. The program acronym and
// year level are known from the form, so any typed shape is normalized to it.
export function normalizeSection(section = "", programName = "", yearLevel = "") {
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

  return raw
    .replace(/\s*-\s*/g, "-")
    .replace(/\s+/g, "");
}

// Live formatter for the section input. It cleans the text as the user types
// without requiring the program or year level to be known yet.
export function formatSectionInput(value = "") {
  let text = String(value ?? "")
    .toUpperCase()
    .replace(/\s*-\s*/g, "-")
    .replace(/\s+/g, "");

  if (/^[A-Z]{2,}\d/.test(text)) {
    text = text.replace(/^([A-Z]+)(\d)/, "$1-$2");
  }

  return text;
}

export function getSectionPrefix(programName = "", yearLevel = "") {
  const acronym = getProgramAcronym(programName);
  const yearNumber = getYearNumber(yearLevel);
  return acronym && yearNumber ? `${acronym}-${yearNumber}` : "";
}

export function applySectionPrefix(section = "", prefix = "") {
  const normalized = normalizeSection(section);
  if (!prefix) return normalized;

  const letter = normalized.match(/([A-Z])$/)?.[1] || "";
  return letter ? `${prefix}${letter}` : prefix;
}

export function formatSection(section = "", programName = "", yearLevel = "") {
  return normalizeSection(section, programName, yearLevel) || String(section || "").trim();
}
