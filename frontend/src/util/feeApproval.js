const TONE_CLASSES = {
  approved: "border-emerald-200 bg-emerald-50 text-emerald-700",
  rejected: "border-rose-200 bg-rose-50 text-rose-700",
  pending: "border-amber-200 bg-amber-50 text-amber-800",
};

// A rejected due-date change keeps the collection itself approved, so it can
// only be identified by the reviewer's decision and the stored review type.
// Older records without `reviewType` are inferred from that approved state.
export const isDueDateChangeRejection = (fee) => {
  const review = fee?.adviserReview;
  if (review?.decision !== "Rejected") return false;
  if (review.reviewType) return review.reviewType === "due_date_change";
  return fee?.approvalStatus === "approved";
};

export const getDuesApprovalState = (fee) => {
  const review = fee?.adviserReview;
  const remarks = String(review?.remarks || "").trim();

  if (review?.decision === "Rejected") {
    const dueDateChange = isDueDateChangeRejection(fee);
    return {
      tone: "rejected",
      label: dueDateChange
        ? "Due Date Change Rejected"
        : "Adviser Rejected",
      className: TONE_CLASSES.rejected,
      isRejected: true,
      isDueDateChange: dueDateChange,
      hasComment: Boolean(remarks),
    };
  }

  const pendingDueDate =
    fee?.approvalStatus !== "approved" && Boolean(fee?.pendingDueDateChange?.dueDate);

  if (pendingDueDate) {
    return {
      tone: "pending",
      label: "Due Date Change Pending",
      className: TONE_CLASSES.pending,
      isRejected: false,
      isDueDateChange: true,
      hasComment: false,
    };
  }

  if (fee?.approvalStatus === "approved" || !fee?.approvalStatus) {
    return {
      tone: "approved",
      label: "Adviser Approved",
      className: TONE_CLASSES.approved,
      isRejected: false,
      isDueDateChange: false,
      hasComment: false,
    };
  }

  return {
    tone: "pending",
    label: "Pending Adviser Approval",
    className: TONE_CLASSES.pending,
    isRejected: false,
    isDueDateChange: false,
    hasComment: false,
  };
};
