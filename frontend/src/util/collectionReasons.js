// Reasons for a collection-only resolution, where no activity is held. The
// secretary picks one of the common reasons or types a custom one under
// "Others". The form stores the choice plus the custom text separately.
export const COLLECTION_REASONS = [
  "Annual Membership Fee",
  "Project Funding",
  "Organization Operations",
];

export const COLLECTION_REASON_OTHERS = "Others";

export const formatCollectionReason = (proposal) => {
  const choice = String(proposal?.duesCollectionReason || "").trim();
  if (!choice) return "";
  if (choice.toLowerCase() === COLLECTION_REASON_OTHERS.toLowerCase()) {
    return (
      String(proposal?.duesCollectionReasonOther || "").trim() ||
      COLLECTION_REASON_OTHERS
    );
  }
  return choice;
};

export default COLLECTION_REASONS;
