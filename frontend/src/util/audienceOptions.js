// Target audience options derived from the organization's actual members.
// The audience is chosen through three cascading columns (program, year level,
// section) so the secretary picks a group that really exists in the roster
// instead of a fixed university-wide list.
import { SIGNATORY_ROLES } from "./memberRoster.js";

export const AUDIENCE_ALL_MEMBERS = "All org members";

// Special audience group that targets the organization's officers only.
export const AUDIENCE_ORG_OFFICERS = "All Org Officers";

// Older resolutions stored this literal for the all-members audience. It is
// still read as all members so existing records keep working.
export const AUDIENCE_LEGACY_ALL_MEMBERS = "Org Members Only";

// Canonical year levels keep the usual order when a member list has several.
export const AUDIENCE_YEAR_ORDER = [
  "1st Year",
  "2nd Year",
  "3rd Year",
  "4th Year",
  "5th Year+",
];

const trimValue = (value) => String(value ?? "").trim();

const keyOf = (value) =>
  trimValue(value).toLowerCase().replace(/\s+/g, " ");

const sameValue = (left, right) => keyOf(left) === keyOf(right);

const uniqueSorted = (values) => {
  const seen = new Map();
  values.forEach((value) => {
    const trimmed = trimValue(value);
    if (!trimmed) return;
    const key = keyOf(trimmed);
    if (!seen.has(key)) seen.set(key, trimmed);
  });
  return [...seen.values()];
};

// A catalog program is stored with its full name ("BS Information
// Technology"), so the audience columns show its acronym ("BSIT"). Short
// values keep their own letters.
export const programShortLabel = (value) => {
  const text = trimValue(value);
  if (!text) return "";
  const capitals = (text.match(/[A-Z0-9]/g) || []).join("");
  if (capitals.length >= 2) return capitals;
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length > 1) {
    const initials = words
      .map((word) => (word.match(/[A-Za-z0-9]/) || [""])[0])
      .join("")
      .toUpperCase();
    if (initials.length >= 2) return initials;
  }
  const letters = (text.match(/[A-Za-z0-9]/g) || []).join("");
  return letters ? letters.toUpperCase() : "";
};

// Older rosters may have a blank program but a section that starts with the
// program ("BSIT 1-A"), so the section prefix is used as a fallback.
export const memberProgramLabel = (member) => {
  const direct = programShortLabel(member?.program);
  if (direct) return direct;
  const section = trimValue(member?.section);
  const match = section.match(/^[A-Za-z&.\s]+/);
  const candidate = match
    ? match[0].replace(/[^A-Za-z0-9]/g, "").toUpperCase()
    : "";
  return candidate.length >= 2 ? candidate : "";
};

const rosterMembers = (roster) =>
  (Array.isArray(roster) ? roster : []).filter(
    (member) => !SIGNATORY_ROLES.includes(member?.role),
  );

const isOfficerMember = (member) => {
  const role = trimValue(member?.role);
  return Boolean(role) && keyOf(role) !== "member";
};

// The options for each column, cascading from the selection above it. Program
// options always list the whole roster; year options follow the chosen
// program; section options follow the chosen program and year.
export const buildAudienceGroups = (roster = [], selection = {}) => {
  const members = rosterMembers(roster);
  const selectedProgram = trimValue(selection.program);
  const selectedYear = trimValue(selection.year);

  const programMembers = selectedProgram
    ? members.filter((member) =>
        sameValue(memberProgramLabel(member), selectedProgram),
      )
    : members;

  const programs = uniqueSorted(
    members.map((member) => memberProgramLabel(member)),
  ).sort((left, right) => left.localeCompare(right));

  const yearSet = new Set(
    programMembers.map((member) => trimValue(member.year)).filter(Boolean),
  );
  const orderedYears = AUDIENCE_YEAR_ORDER.filter((year) =>
    yearSet.has(year),
  );
  const extraYears = [...yearSet]
    .filter((year) => !AUDIENCE_YEAR_ORDER.includes(year))
    .sort((left, right) => left.localeCompare(right));
  const years = [...orderedYears, ...extraYears];

  const sectionMembers = selectedYear
    ? programMembers.filter(
        (member) => trimValue(member.year) === selectedYear,
      )
    : programMembers;
  const sections = uniqueSorted(
    sectionMembers.map((member) => member.section),
  ).sort((left, right) =>
    left.localeCompare(right, undefined, { numeric: true }),
  );

  return { programs, years, sections };
};

export const isAllMembersLabel = (label) => {
  const value = trimValue(label);
  return (
    value === AUDIENCE_ALL_MEMBERS || value === AUDIENCE_LEGACY_ALL_MEMBERS
  );
};

// The saved label shown in the document, review, and list. It always starts
// from the all-members wording and adds the chosen columns.
export const composeAudienceLabel = (selection = {}) => {
  const program = trimValue(selection.program);
  const year = trimValue(selection.year);
  const section = trimValue(selection.section);

  if (program === AUDIENCE_ORG_OFFICERS) return AUDIENCE_ORG_OFFICERS;

  const base =
    program && year
      ? `${program} ${year}`
      : program
        ? `All ${program}`
        : year
          ? `All ${year}`
          : AUDIENCE_ALL_MEMBERS;

  if (!section) return base;
  if (!program && !year) return section;
  return `${base} - ${section}`;
};

// Reads a saved label back into the three columns. Returns null when the label
// does not describe a roster group, so the caller can keep the legacy text.
export const parseAudienceSelection = (label, roster = []) => {
  const text = trimValue(label);
  if (!text) return null;
  if (isAllMembersLabel(text)) {
    return { program: "", year: "", section: "" };
  }
  if (
    keyOf(text) === keyOf(AUDIENCE_ORG_OFFICERS) ||
    keyOf(text) === "officers" ||
    keyOf(text) === "org officers" ||
    keyOf(text) === "all org officer" ||
    keyOf(text) === "all oo" ||
    keyOf(text) === "oo"
  ) {
    return { program: AUDIENCE_ORG_OFFICERS, year: "", section: "" };
  }

  const yearOnly = text.match(/^(.+?)\s+only$/i);
  if (yearOnly) {
    return { program: "", year: yearOnly[1].trim(), section: "" };
  }

  const groups = buildAudienceGroups(roster);
  const programs = groups.programs;
  const sections = groups.sections;
  const years = groups.years;

  // Section-only labels, e.g. "BSIT 1-A".
  const matchedSection = sections.find((section) => sameValue(section, text));
  if (matchedSection) {
    return { program: "", year: "", section: matchedSection };
  }

  // "All <program>" or "All <year>".
  const allMatch = text.match(/^all\s+(.+)$/i);
  if (allMatch) {
    const rest = allMatch[1].trim();
    const matchedProgram = programs.find((program) =>
      sameValue(program, rest),
    );
    if (matchedProgram) {
      return { program: matchedProgram, year: "", section: "" };
    }
    const matchedYear = years.find((year) => sameValue(year, rest));
    if (matchedYear) {
      return { program: "", year: matchedYear, section: "" };
    }
  }

  // "<program> <year>", e.g. "BSIT 1st Year".
  const orderedPrograms = [...programs].sort(
    (left, right) => right.length - left.length,
  );
  for (const program of orderedPrograms) {
    if (!text.toLowerCase().startsWith(`${program.toLowerCase()} `)) continue;
    const rest = text.slice(program.length + 1).trim();
    const matchedYear = years.find(
      (year) => year.toLowerCase() === rest.toLowerCase(),
    );
    if (matchedYear) {
      return { program, year: matchedYear, section: "" };
    }
  }

  return null;
};

// Members that belong to the chosen columns. Program matching uses the short
// label so a full catalog name and an already-short value line up.
export const matchAudienceMembers = (roster = [], selection = {}) => {
  const program = trimValue(selection.program);
  const year = trimValue(selection.year);
  const section = trimValue(selection.section);

  if (program === AUDIENCE_ORG_OFFICERS) {
    return rosterMembers(roster).filter(isOfficerMember);
  }

  return rosterMembers(roster).filter((member) => {
    if (program && !sameValue(memberProgramLabel(member), program)) {
      return false;
    }
    if (year && trimValue(member.year) !== year) return false;
    if (section && trimValue(member.section) !== section) return false;
    return true;
  });
};

// Kept for the collection-only year picker and older saved labels.
// "1st Year only" -> "1st Year"; all-members and legacy labels -> "".
export const audienceYearLevel = (audience) => {
  const label = trimValue(audience);
  if (isAllMembersLabel(label)) return "";
  const match = label.match(/^(.+?)\s+only$/i);
  return match ? match[1].trim() : "";
};

// The original one-column list. Some screens and tests still read it, so it
// stays available even though the resolution form now uses three columns.
export const buildAudienceOptions = (roster = []) => {
  const years = new Set();
  for (const member of rosterMembers(roster)) {
    const year = trimValue(member.year);
    if (year) years.add(year);
  }

  const ordered = AUDIENCE_YEAR_ORDER.filter((year) => years.has(year));
  const extra = [...years]
    .filter((year) => !AUDIENCE_YEAR_ORDER.includes(year))
    .sort((left, right) => left.localeCompare(right));

  return [
    AUDIENCE_ALL_MEMBERS,
    ...[...ordered, ...extra].map((year) => `${year} only`),
  ];
};

export default buildAudienceOptions;
