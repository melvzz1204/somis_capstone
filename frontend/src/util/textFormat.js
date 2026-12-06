// Capitalizes the first letter of every word while leaving the rest of the
// word untouched, so acronyms like CICSSO and OVPSAS keep their casing.
export const capitalizeTitle = (value) =>
  String(value ?? "").replace(
    /(^|[\s\-/])(\p{L})/gu,
    (_match, separator, letter) => `${separator}${letter.toUpperCase()}`,
  );

export default capitalizeTitle;
