const AUDIENCE_ALL_MEMBERS = "All org members";
const AUDIENCE_ORG_OFFICERS = "All Org Officers";

const trimValue = (value) => String(value ?? "").trim();

// Build the same audience label the resolution form shows. Kept in sync with
// frontend/src/util/audienceOptions.js so a client that only sends the
// structured columns still stores a readable targetAudience.
const composeAudienceLabel = ({ program, year, section } = {}) => {
  const targetProgram = trimValue(program);
  const targetYear = trimValue(year);
  const targetSection = trimValue(section);

  if (targetProgram === AUDIENCE_ORG_OFFICERS) return AUDIENCE_ORG_OFFICERS;

  const base =
    targetProgram && targetYear
      ? `${targetProgram} ${targetYear}`
      : targetProgram
        ? `All ${targetProgram}`
        : targetYear
          ? `All ${targetYear}`
          : AUDIENCE_ALL_MEMBERS;

  if (!targetSection) return base;
  if (!targetProgram && !targetYear) return targetSection;
  return `${base} - ${targetSection}`;
};

module.exports = {
  AUDIENCE_ALL_MEMBERS,
  AUDIENCE_ORG_OFFICERS,
  composeAudienceLabel,
};
