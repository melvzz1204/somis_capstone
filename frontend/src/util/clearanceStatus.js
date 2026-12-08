const currentAcademicYearStart = new Date().getFullYear();

export const CLEARANCE_ACADEMIC_YEAR = `${currentAcademicYearStart} - ${currentAcademicYearStart + 1}`;

// Due status will be generated from recorded organization fees later. The
// fixed clearance categories are intentionally removed until that automation
// is in place.
export const CLEARANCE_REQUIREMENTS = [];

export function getOrganizationClearanceConfig(organization) {
  const acronym = String(organization?.acronym || "ORG")
    .trim()
    .toUpperCase();
  const college = String(organization?.college || "").trim();
  const name = String(organization?.name || `${acronym} Organization`).trim();

  return {
    acronym,
    college,
    name,
    title: `${acronym} Annual Clearance`,
  };
}

export function getOrganizationRequirements() {
  return CLEARANCE_REQUIREMENTS.map((requirement) => ({ ...requirement }));
}

export const normalizeClearanceText = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const academicYearKey = (value) =>
  String(value || "")
    .match(/\d{4}/g)
    ?.slice(0, 2)
    .join("-") || "";

const academicYearForDate = (value) => {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "";
  const month = date.getMonth() + 1;
  const year = date.getFullYear();
  if (month >= 8) return `${year}-${year + 1}`;
  if (month <= 5) return `${year - 1}-${year}`;
  return `${year}-${year + 1}`;
};

const isFineInAcademicYear = (fine, requestedYear) => {
  if (!requestedYear) return true;
  const storedYear = academicYearKey(fine?.academicYear);
  if (storedYear) return storedYear === requestedYear;
  return (
    academicYearForDate(fine?.event?.startDateTime || fine?.createdAt) ===
    requestedYear
  );
};

const getAttendanceFineRequirement = (
  requirement,
  attendanceFines,
  payments,
  academicYear,
) => {
  const requestedYear = academicYearKey(academicYear);
  const relevantFines = attendanceFines.filter((fine) =>
    isFineInAcademicYear(fine, requestedYear),
  );

  const pendingFineIds = new Set();
  payments.forEach((payment) => {
    if (payment?.status !== "PENDING_MANUAL_REVIEW") return;
    (payment.fineAllocations || []).forEach((allocation) => {
      const fineId = String(allocation?.fine?._id || allocation?.fine || "");
      if (fineId) pendingFineIds.add(fineId);
    });
  });

  const paidFines = relevantFines.filter((fine) => fine.status === "PAID");
  const waivedFines = relevantFines.filter((fine) => fine.status === "WAIVED");
  const unpaidFines = relevantFines.filter(
    (fine) => fine.status !== "PAID" && fine.status !== "WAIVED",
  );
  const pendingFines = unpaidFines.filter((fine) =>
    pendingFineIds.has(String(fine._id)),
  );
  const remainingUnpaidFines = unpaidFines.filter(
    (fine) => !pendingFineIds.has(String(fine._id)),
  );

  const sumAmount = (fines) =>
    fines.reduce((total, fine) => total + Number(fine.amount || 0), 0);
  const amountDue = sumAmount(unpaidFines);

  let status;
  let isSatisfied;
  if (relevantFines.length === 0) {
    status = "Exempted";
    isSatisfied = true;
  } else if (remainingUnpaidFines.length > 0) {
    status = "Unpaid";
    isSatisfied = false;
  } else if (pendingFines.length > 0) {
    status = "For review";
    isSatisfied = false;
  } else if (paidFines.length === 0) {
    status = "Exempted";
    isSatisfied = true;
  } else {
    status = "Paid";
    isSatisfied = true;
  }

  return {
    ...requirement,
    fee: null,
    fees: [],
    payment: null,
    status,
    isSatisfied,
    attendanceFines: relevantFines,
    amountDue,
    paidAmount: sumAmount(paidFines),
    waivedAmount: sumAmount(waivedFines),
    pendingCount: pendingFines.length,
    unpaidCount: remainingUnpaidFines.length,
    paidCount: paidFines.length,
    waivedCount: waivedFines.length,
  };
};

const feeIdFor = (fee) => String(fee?._id || "");

const paymentFeeIdsFor = (payment) => {
  const allocations = Array.isArray(payment?.feeAllocations)
    ? payment.feeAllocations
    : [];
  if (allocations.length) {
    return allocations
      .map((allocation) => String(allocation?.fee?._id || allocation?.fee || ""))
      .filter(Boolean);
  }
  const feeId = String(payment?.fee?._id || payment?.fee || "");
  return feeId ? [feeId] : [];
};

// A dues collection flagged with `requiresClearance` becomes one clearance
// requirement. It is matched to payments by fee id rather than category so two
// flagged collections in the same category never satisfy each other.
const buildFeeRequirement = (fee, payments = []) => {
  const requirement = {
    id: `fee:${feeIdFor(fee)}`,
    label: String(fee?.title || "").trim() || "Dues collection",
    feeCategories: [String(fee?.category || "").trim().toLowerCase()],
    exemptible: false,
    sourceFeeId: feeIdFor(fee),
    fee,
    fees: [fee],
  };

  // A collection that does not target this student is not a blocker. Marking it
  // exempted keeps the clearance total honest without hiding the collection.
  if (fee?.applicableToStudent === false) {
    return {
      ...requirement,
      payment: null,
      status: "Exempted",
      isSatisfied: true,
    };
  }

  const feePayments = payments.filter((payment) =>
    paymentFeeIdsFor(payment).includes(feeIdFor(fee)),
  );
  const verified = feePayments.find(
    (payment) => payment.status === "VERIFIED",
  );
  if (verified) {
    return {
      ...requirement,
      payment: verified,
      status: "Paid",
      isSatisfied: true,
    };
  }

  const rejected = feePayments.find(
    (payment) => payment.status === "REJECTED",
  );
  if (rejected) {
    return {
      ...requirement,
      payment: rejected,
      status: "Rejected",
      isSatisfied: false,
    };
  }

  const pending = feePayments.find(
    (payment) => payment.status === "PENDING_MANUAL_REVIEW",
  );
  if (pending) {
    return {
      ...requirement,
      payment: pending,
      status: "For review",
      isSatisfied: false,
    };
  }

  return {
    ...requirement,
    payment: null,
    status: "Unpaid",
    isSatisfied: false,
  };
};

const isMatchingFee = (requirement, fee) => {
  const category = String(fee?.category || "")
    .trim()
    .toLowerCase();
  if (requirement.feeCategories.includes(category)) return true;

  // Preserve historical custom dues created before the clearance categories
  // were added to the collection form.
  const title = normalizeClearanceText(fee?.title);
  const legacyTitleMatches = {
    "organization-fee":
      title.includes(" fee") ||
      title.includes("organization fee") ||
      title.includes("membership fee"),
    paf: title.includes("paf"),
    "study-center": title.includes("study center"),
    "attendance-fines": title.includes("attendance fine"),
    "organization-week-fee":
      title.includes("week fee") || title.includes("organization week"),
  };

  return Boolean(legacyTitleMatches[requirement.id]);
};

export function getClearanceRequirements(
  fees = [],
  payments = [],
  academicYear = CLEARANCE_ACADEMIC_YEAR,
  organization = null,
  attendanceFines = null,
) {
  const requestedYear = academicYearKey(academicYear);
  const eligibleFees = fees.filter(
    (fee) => academicYearKey(fee.academicYear) === requestedYear,
  );

  const staticRequirements = getOrganizationRequirements(organization).map((requirement) => {
    // Attendance fines are event penalties, not dues collections. When the
    // caller supplies fine records, they are the authoritative source for this
    // requirement. A null value keeps the legacy fee-drive behavior for older
    // callers.
    if (
      requirement.id === "attendance-fines" &&
      Array.isArray(attendanceFines)
    ) {
      return getAttendanceFineRequirement(
        requirement,
        attendanceFines,
        payments,
        academicYear,
      );
    }

    const matchingFees = eligibleFees.filter((candidate) =>
      isMatchingFee(requirement, candidate),
    );

    if (matchingFees.length === 0) {
      return {
        ...requirement,
        fee: null,
        fees: [],
        payment: null,
        status: "Not encoded",
        isSatisfied: false,
      };
    }

    const applicableFees = matchingFees.filter(
      (candidate) => candidate.applicableToStudent !== false,
    );
    const representativeFee = applicableFees[0] || matchingFees[0];

    if (applicableFees.length === 0) {
      return {
        ...requirement,
        fee: representativeFee,
        fees: matchingFees,
        payment: null,
        status: requirement.exemptible ? "Exempted" : "Unpaid",
        isSatisfied: requirement.exemptible,
      };
    }

    const paymentStates = applicableFees.map((fee) => {
      const feePayments = payments.filter((payment) =>
        paymentFeeIdsFor(payment).includes(feeIdFor(fee)),
      );

      return {
        fee,
        verified: feePayments.find((payment) => payment.status === "VERIFIED"),
        pending: feePayments.find(
          (payment) => payment.status === "PENDING_MANUAL_REVIEW",
        ),
        rejected: feePayments.find((payment) => payment.status === "REJECTED"),
      };
    });
    const verifiedState = paymentStates.find((state) => state.verified);

    // Multiple fee drives can represent the same clearance requirement. Once
    // one applicable drive is verified, the category-level requirement is paid.
    if (verifiedState) {
      return {
        ...requirement,
        fee: verifiedState.fee,
        fees: applicableFees,
        payment: verifiedState.verified,
        status: "Paid",
        isSatisfied: true,
      };
    }

    const unresolvedStates = paymentStates.filter((state) => !state.verified);
    const rejectedState = unresolvedStates.find((state) => state.rejected);
    const unpaidState = unresolvedStates.find(
      (state) => !state.pending && !state.rejected,
    );
    const pendingState = unresolvedStates.find((state) => state.pending);
    const status = rejectedState
      ? "Rejected"
      : unpaidState
        ? "Unpaid"
        : "For review";
    const statusState = rejectedState || unpaidState || pendingState;

    return {
      ...requirement,
      fee: statusState?.fee || representativeFee,
      fees: applicableFees,
      payment:
        statusState?.rejected ||
        statusState?.pending ||
        statusState?.verified ||
        null,
      status,
      isSatisfied: false,
    };
  });

  // Dues collections flagged with `requiresClearance` are the source of the
  // annual clearance checklist. The static requirements above stay for legacy
  // categories and remain empty until those are fully retired.
  const feeRequirements = eligibleFees
    .filter((fee) => fee?.requiresClearance === true)
    .map((fee) => buildFeeRequirement(fee, payments));

  return [...staticRequirements, ...feeRequirements];
}

export function isCicssoOrganization(organization) {
  return Boolean(
    organization?._id || organization?.name || organization?.acronym,
  );
}

export function getClearanceSummary(
  organization,
  fees = [],
  payments = [],
  academicYear = CLEARANCE_ACADEMIC_YEAR,
  attendanceFines = null,
) {
  const requirements = getClearanceRequirements(
    fees,
    payments,
    academicYear,
    organization,
    attendanceFines,
  );
  const satisfiedCount = requirements.filter(
    (requirement) => requirement.isSatisfied,
  ).length;
  const isCicsso = Boolean(
    organization?._id || organization?.name || organization?.acronym,
  );

  return {
    requirements,
    satisfiedCount,
    isCicsso,
    academicYear,
    isCleared:
      isCicsso &&
      requirements.length > 0 &&
      satisfiedCount === requirements.length,
  };
}
