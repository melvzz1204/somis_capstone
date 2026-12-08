// Suggestions for the Source of Funds row. The list is intentionally short:
// these are the common non-borrowed sources, and "Others" lets the secretary
// type a custom one. Borrowed funds have their own section in the form.

export const COMMON_FUND_SOURCES = ["Donation", "Sponsor", "Fundraiser"];

export const buildSourceSuggestions = (query = "") => {
  const raw = String(query || "")
    .trim()
    .toLowerCase();

  const suggestions = COMMON_FUND_SOURCES.filter((name) =>
    raw ? name.toLowerCase().includes(raw) : true,
  ).map((name) => ({
    key: `common-${name.toLowerCase()}`,
    kind: "common",
    name,
  }));

  // "Others" clears the field so the secretary can type a custom source.
  if (!raw || "others".startsWith(raw)) {
    suggestions.push({
      key: "common-others",
      kind: "other",
      name: "Others",
    });
  }

  return suggestions;
};

export default COMMON_FUND_SOURCES;
