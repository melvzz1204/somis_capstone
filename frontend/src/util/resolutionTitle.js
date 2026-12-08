// Resolution titles are auto-filled from the linked plan project's
// Program / Service, then suffixed with RESOLUTION.
const SUFFIX = " RESOLUTION";
const MAX_LENGTH = 200;

export const buildResolutionTitle = (value) => {
  const base = String(value || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!base) return "";

  let withoutSuffix = base;
  while (/(^|\s+)RESOLUTION$/i.test(withoutSuffix)) {
    withoutSuffix = withoutSuffix
      .replace(/(^|\s+)RESOLUTION$/i, "")
      .trim();
  }
  if (!withoutSuffix) return "RESOLUTION";

  return `${withoutSuffix.slice(0, MAX_LENGTH - SUFFIX.length).trimEnd()}${SUFFIX}`.toUpperCase();
};

export default buildResolutionTitle;
