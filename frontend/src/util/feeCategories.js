// Shared fee category options so the resolution's dues plan and the dues
// creation form always offer the same choices. These are the four major
// clearance requirements collected by the organization.
export const buildFeeCategories = ({ org, user } = {}) => {
  const orgDisplayName =
    org?.name || user?.organization?.name || user?.org?.name || "Organization";
  const orgFeePrefix = String(
    org?.acronym ||
      user?.organization?.acronym ||
      user?.org?.acronym ||
      orgDisplayName,
  )
    .trim()
    .toUpperCase();

  return [
    { value: "study_center", label: "Study Center" },
    { value: "organization_week_fee", label: `${orgFeePrefix} Week Fee` },
    { value: "organization_fee", label: `${orgFeePrefix} Fee` },
    { value: "paf", label: `${orgFeePrefix} PAF` },
    { value: "others", label: "Others Fee" },
  ];
};

export default buildFeeCategories;
